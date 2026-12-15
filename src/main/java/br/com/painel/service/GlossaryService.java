package br.com.painel.service;

import br.com.painel.repository.DocumentStore;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.Duration;

// Glossary content, independent of deploys: the live copy is conteudo/glossario.json in the data bucket (S3 in
// production, data/ locally), sent with ./glossario.sh. Missing or broken there → the copy bundled in the jar
// (src/main/resources/glossario.json). Kept in memory for TTL, so an upload shows up within that time.
@ApplicationScoped
public class GlossaryService {

    public static final String KEY = "conteudo/glossario.json";
    static final String BUNDLED = "/glossario.json";
    static final Duration TTL = Duration.ofMinutes(2);

    private static final Logger LOG = LoggerFactory.getLogger(GlossaryService.class);

    private final DocumentStore store;
    private final ObjectMapper mapper;
    private final Clock clock;
    private volatile byte[] cached;
    private volatile long cachedAt;

    @Inject
    public GlossaryService(DocumentStore store, ObjectMapper mapper) {
        this(store, mapper, Clock.systemUTC());
    }

    GlossaryService(DocumentStore store, ObjectMapper mapper, Clock clock) {
        this.store = store;
        this.mapper = mapper;
        this.clock = clock;
    }

    public byte[] get() {
        long now = clock.millis();
        byte[] body = cached;
        if (body != null && now - cachedAt < TTL.toMillis()) {
            return body;
        }
        body = load();
        cached = body;
        cachedAt = now;
        return body;
    }

    private byte[] load() {
        try {
            byte[] live = store.read(KEY).map(DocumentStore.Document::body).orElse(null);
            if (live != null && valid(live)) {
                return live;
            }
            if (live != null) {
                LOG.warn("{} inválido (sem a lista \"termos\"): usando a cópia embutida", KEY);
            }
        } catch (RuntimeException e) {
            LOG.warn("glossário: falha ao ler {} ({}); usando a cópia embutida", KEY, e.toString());
        }
        return bundled();
    }

    private boolean valid(byte[] body) {
        try {
            JsonNode root = mapper.readTree(body);
            return root != null && root.path("termos").isArray() && root.path("categorias").isArray();
        } catch (IOException e) {
            return false;
        }
    }

    private static byte[] bundled() {
        try (InputStream in = GlossaryService.class.getResourceAsStream(BUNDLED)) {
            if (in == null) {
                throw new IllegalStateException("cópia embutida do glossário não encontrada: " + BUNDLED);
            }
            return in.readAllBytes();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
