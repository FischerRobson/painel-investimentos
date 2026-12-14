package br.com.painel.service;

import br.com.painel.config.AppConfig;
import br.com.painel.dto.TreasuryResponse;
import br.com.painel.dto.TreasuryBond;
import br.com.painel.util.Http;
import br.com.painel.util.ProviderCall;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.cache.CacheResult;
import jakarta.enterprise.context.ApplicationScoped;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

// Tesouro Direto prices and rates from the public Tesouro Transparente CSV ("Preço e Taxa do Tesouro Direto").
// The file holds the whole history since 2002 (~15 MB), but with the most recent date at the top: we read only the first
// block of dates and close the connection as soon as an older date shows up. If the order ever flips to oldest first,
// the same rule reads the whole file and is still right (only slower).
@ApplicationScoped
public class TreasuryService {

    static final String URL = "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3"
            + "/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv";

    private static final Logger LOG = LoggerFactory.getLogger(TreasuryService.class);
    private static final DateTimeFormatter BR = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private static final DateTimeFormatter STALE_FMT = DateTimeFormatter.ofPattern("dd/MM HH:mm");
    private static final List<String> COLUMNS = List.of("Tipo Titulo", "Data Vencimento", "Data Base",
            "Taxa Compra Manha", "Taxa Venda Manha", "PU Compra Manha", "PU Venda Manha", "PU Base Manha");

    private final ObjectMapper mapper;
    private final Path diskFile;

    public TreasuryService(ObjectMapper mapper, AppConfig config) {
        this.mapper = mapper;
        this.diskFile = Path.of(config.treasuryCacheFile());
    }

    public TreasuryResponse bonds() {
        try {
            return fresh();
        } catch (RuntimeException e) {
            // Source down: use the last good answer saved on disk and report its date (stale)
            TreasuryResponse fallback = fromDisk();
            if (fallback == null) {
                throw e;
            }
            LOG.warn("Tesouro Direto unavailable ({}); using data saved at {}", e.getMessage(), fallback.stale());
            return fallback;
        }
    }

    @CacheResult(cacheName = "tesouro")
    public TreasuryResponse fresh() {
        TreasuryResponse r = ProviderCall.run("tesouro", "preco-taxa csv", this::download);
        save(r);
        return r;
    }

    private TreasuryResponse download() {
        HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NORMAL).build();
        HttpRequest req = HttpRequest.newBuilder(URI.create(URL)).timeout(Duration.ofSeconds(20))
                .header("User-Agent", Http.USER_AGENT).GET().build();
        try {
            HttpResponse<InputStream> resp = client.send(req, HttpResponse.BodyHandlers.ofInputStream());
            // Closing the stream midway aborts the download of the rest of the file
            try (BufferedReader in = new BufferedReader(new InputStreamReader(resp.body(), StandardCharsets.ISO_8859_1))) {
                if (resp.statusCode() != 200) {
                    throw new IllegalStateException("HTTP " + resp.statusCode());
                }
                return parse(in);
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("interrupted", e);
        }
    }

    // Pure (testable): bonds of the most recent base date, stopping at the first older line.
    static TreasuryResponse parse(BufferedReader in) throws IOException {
        String header = in.readLine();
        if (header == null) {
            throw new IllegalStateException("CSV vazio");
        }
        List<String> cols = Arrays.stream(header.replace("﻿", "").split(";")).map(String::trim).toList();
        int[] idx = new int[COLUMNS.size()];
        for (int i = 0; i < idx.length; i++) {
            idx[i] = cols.indexOf(COLUMNS.get(i));
            if (idx[i] < 0) {
                throw new IllegalStateException("formato do CSV mudou: falta a coluna " + COLUMNS.get(i));
            }
        }
        LocalDate max = null;
        List<TreasuryBond> out = new ArrayList<>();
        for (String line; (line = in.readLine()) != null; ) {
            String[] f = line.split(";", -1);
            if (f.length < cols.size()) {
                continue;
            }
            LocalDate base;
            try {
                base = LocalDate.parse(f[idx[2]].trim(), BR);
            } catch (DateTimeParseException e) {
                continue;
            }
            if (max != null && base.isBefore(max)) {
                break; // file in descending order: the rest is history
            }
            if (max == null || base.isAfter(max)) {
                max = base;
                out.clear();
            }
            String type = f[idx[0]].trim();
            LocalDate maturity;
            try {
                maturity = LocalDate.parse(f[idx[1]].trim(), BR);
            } catch (DateTimeParseException e) {
                continue;
            }
            out.add(new TreasuryBond(type, maturity.toString(), index(type), type.contains("Juros Semestrais"),
                    num(f[idx[3]]), num(f[idx[4]]), num(f[idx[5]]), num(f[idx[6]]), num(f[idx[7]])));
        }
        if (max == null) {
            throw new IllegalStateException("CSV sem linhas válidas");
        }
        out.sort(Comparator.comparing(TreasuryBond::type).thenComparing(TreasuryBond::maturity));
        return new TreasuryResponse(max.toString(), out, null);
    }

    static String index(String type) {
        if (type.contains("Selic")) return "selic";
        if (type.contains("IGPM")) return "igpm";
        if (type.contains("Prefixado")) return "pre";
        return "ipca"; // IPCA+, IPCA+ com Juros Semestrais, Educa+ and Renda+ are all IPCA-linked
    }

    private static Double num(String s) {
        String v = s.trim();
        if (v.isEmpty()) {
            return null;
        }
        try {
            return Double.parseDouble(v.replace(".", "").replace(',', '.'));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private void save(TreasuryResponse r) {
        Map<String, Object> file = new LinkedHashMap<>();
        file.put("saved", Instant.now().getEpochSecond());
        file.put("data", r.date());
        file.put("titulos", r.bonds());
        try {
            mapper.writeValue(diskFile.toFile(), file);
        } catch (IOException e) {
            LOG.warn("Could not save {}: {}", diskFile, e.getMessage());
        }
    }

    private TreasuryResponse fromDisk() {
        if (!Files.exists(diskFile)) {
            return null;
        }
        try {
            JsonNode old = mapper.readTree(diskFile.toFile());
            List<TreasuryBond> bonds = new ArrayList<>();
            for (JsonNode t : old.path("titulos")) {
                bonds.add(mapper.treeToValue(t, TreasuryBond.class));
            }
            String stale = STALE_FMT.format(Instant.ofEpochSecond(old.path("saved").asLong()).atZone(ZoneId.systemDefault()));
            return new TreasuryResponse(old.path("data").asText(), bonds, stale);
        } catch (IOException e) {
            return null;
        }
    }
}
