package br.com.painel.service;

import br.com.painel.config.AppConfig;
import br.com.painel.repository.DocumentStore;
import br.com.painel.repository.DocumentStore.Condition;
import br.com.painel.repository.FileDocumentStore;
import br.com.painel.repository.S3DocumentStore;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import software.amazon.awssdk.services.s3.S3Client;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;

// Cópia das respostas das APIs externas (ativos) num único arquivo no bucket de cache. Fica entre a memória (Caffeine,
// do @CacheResult) e a fonte: sobrevive a cold start do Lambda, que zera a memória e o /tmp.
//
// - Leitura: entrada dentro da validade da fonte → usa. Senão, busca na fonte e grava.
// - Fonte fora do ar: serve a cópia vencida, desde que tenha menos de RETENTION (o aviso vai para o log).
// - Gravação: poda as entradas mais velhas que RETENTION. Sem trava entre ambientes: se duas Lambdas gravarem ao mesmo
//   tempo, uma pode perder a entrada da outra. Para cache isso é aceitável.
@ApplicationScoped
public class AssetCache {

    static final String FILE = "ativos.json";
    static final Duration RETENTION = Duration.ofDays(7);

    private static final Logger LOG = LoggerFactory.getLogger(AssetCache.class);
    private static final TypeReference<Map<String, Entry>> FILE_TYPE = new TypeReference<>() {
    };

    record Entry(long saved, JsonNode value) {
    }

    private final DocumentStore store;
    private final ObjectMapper mapper;
    private final Clock clock;

    @Inject
    public AssetCache(AppConfig config, Instance<S3Client> s3, ObjectMapper mapper) {
        this(store(config.cache(), s3), mapper, Clock.systemUTC());
    }

    AssetCache(DocumentStore store, ObjectMapper mapper, Clock clock) {
        this.store = store;
        this.mapper = mapper;
        this.clock = clock;
    }

    private static DocumentStore store(AppConfig.Cache cfg, Instance<S3Client> s3) {
        return switch (cfg.type()) {
            case "s3" -> new S3DocumentStore(s3.get(), cfg.bucket()
                    .orElseThrow(() -> new IllegalStateException("painel.cache.bucket is required when painel.cache.type is s3")));
            case "file" -> new FileDocumentStore(Path.of(cfg.dir()));
            default -> throw new IllegalStateException("invalid painel.cache.type: " + cfg.type());
        };
    }

    // ttl: validade desta fonte (a mesma que tinha no Caffeine). fetch: a chamada à API externa.
    public <T> T get(String key, Duration ttl, TypeReference<T> type, Supplier<T> fetch) {
        Map<String, Entry> file = load().orElse(Map.of());
        Entry entry = file.get(key);
        long now = clock.millis();
        if (entry != null && now - entry.saved() < ttl.toMillis()) {
            T hit = read(key, entry, type);
            if (hit != null) {
                return hit;
            }
        }
        try {
            T fresh = fetch.get();
            put(key, fresh);
            return fresh;
        } catch (RuntimeException e) {
            boolean usable = entry != null && now - entry.saved() < RETENTION.toMillis();
            T old = usable ? read(key, entry, type) : null;
            if (old == null) {
                throw e;
            }
            LOG.warn("cache=ativos outcome=stale key={} savedAt={} error=\"{}\"", key,
                    Instant.ofEpochMilli(entry.saved()), e.getMessage());
            return old;
        }
    }

    // Grava sem buscar: para quem já tem o valor atual na mão (ex.: a foto diária, que sempre consulta a fonte).
    // Nunca lança: falha de cache não pode derrubar a resposta.
    public synchronized void put(String key, Object value) {
        try {
            Optional<Map<String, Entry>> loaded = load();
            if (loaded.isEmpty()) {
                return; // não conseguiu ler: não regrava, para não apagar as outras entradas
            }
            Map<String, Entry> file = new LinkedHashMap<>(loaded.get());
            long now = clock.millis();
            file.values().removeIf(e -> now - e.saved() >= RETENTION.toMillis());
            file.put(key, new Entry(now, mapper.valueToTree(value)));
            store.write(FILE, mapper.writeValueAsBytes(file), Condition.any());
        } catch (IOException | RuntimeException e) {
            LOG.warn("cache=ativos outcome=write-error key={} error=\"{}\"", key, e.getMessage());
        }
    }

    // Para a tela: quantas entradas valem (dentro da retenção) e a idade da mais antiga e da mais recente, em epoch ms.
    public record Status(int itens, Long maisAntiga, Long maisRecente) {
    }

    public synchronized Status status() {
        Map<String, Entry> file = load().orElseThrow(() -> new IllegalStateException("não consegui ler o cache de ativos"));
        long now = clock.millis();
        List<Long> saves = file.values().stream().map(Entry::saved).filter(t -> now - t < RETENTION.toMillis()).sorted().toList();
        if (saves.isEmpty()) {
            return new Status(0, null, null);
        }
        return new Status(saves.size(), saves.get(0), saves.get(saves.size() - 1));
    }

    // Esvazia o arquivo. Lança se não conseguir gravar: quem chamou (o botão da tela) precisa saber.
    public synchronized void clear() {
        try {
            store.write(FILE, mapper.writeValueAsBytes(Map.of()), Condition.any());
        } catch (IOException e) {
            throw new IllegalStateException("não consegui limpar o cache de ativos: " + e.getMessage(), e);
        }
    }

    // Vazio = não deu para ler (erro de rede ou de permissão). Arquivo inexistente ou corrompido = mapa vazio.
    private Optional<Map<String, Entry>> load() {
        try {
            Optional<DocumentStore.Document> doc = store.read(FILE);
            if (doc.isEmpty()) {
                return Optional.of(new LinkedHashMap<>());
            }
            try {
                return Optional.of(new LinkedHashMap<>(mapper.readValue(doc.get().body(), FILE_TYPE)));
            } catch (IOException e) {
                LOG.warn("cache=ativos outcome=corrupt-file, recriando ({})", e.getMessage());
                return Optional.of(new LinkedHashMap<>());
            }
        } catch (RuntimeException e) {
            LOG.warn("cache=ativos outcome=read-error error=\"{}\"", e.getMessage());
            return Optional.empty();
        }
    }

    // null = o formato guardado não serve mais para este tipo (ex.: o DTO mudou): trata como ausente.
    private <T> T read(String key, Entry entry, TypeReference<T> type) {
        try {
            return mapper.convertValue(entry.value(), type);
        } catch (IllegalArgumentException e) {
            LOG.warn("cache=ativos outcome=format-changed key={} error=\"{}\"", key, e.getMessage());
            return null;
        }
    }
}
