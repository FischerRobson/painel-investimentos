package br.com.painel.service;

import br.com.painel.repository.DocumentStore.Condition;
import br.com.painel.repository.FileDocumentStore;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GlossaryServiceTest {

    private static final String LIVE = "{\"categorias\":[{\"id\":\"x\",\"nome\":\"X\"}],\"termos\":[]}";
    private static final String LIVE2 = "{\"categorias\":[],\"termos\":[]}";

    @TempDir
    Path dir;

    private final MutableClock clock = new MutableClock();

    private GlossaryService service(FileDocumentStore store) {
        return new GlossaryService(store, new ObjectMapper(), clock);
    }

    private static String text(byte[] b) {
        return new String(b, StandardCharsets.UTF_8);
    }

    @Test
    void withoutTheS3CopyServesTheBundledOne() throws Exception {
        String body = text(service(new FileDocumentStore(dir)).get());
        assertTrue(new ObjectMapper().readTree(body).path("termos").size() > 100, "cópia embutida com os verbetes");
    }

    @Test
    void servesTheS3CopyAndPicksUpAChangeAfterTheTtl() {
        FileDocumentStore store = new FileDocumentStore(dir);
        store.write(GlossaryService.KEY, LIVE.getBytes(StandardCharsets.UTF_8), Condition.any());
        GlossaryService glossary = service(store);
        assertEquals(LIVE, text(glossary.get()));

        store.write(GlossaryService.KEY, LIVE2.getBytes(StandardCharsets.UTF_8), Condition.any());
        assertEquals(LIVE, text(glossary.get()), "ainda dentro do TTL");
        clock.now = clock.now.plus(GlossaryService.TTL);
        assertEquals(LIVE2, text(glossary.get()));
    }

    @Test
    void brokenS3CopyFallsBackToTheBundledOne() {
        FileDocumentStore store = new FileDocumentStore(dir);
        store.write(GlossaryService.KEY, "{\"termos\":".getBytes(StandardCharsets.UTF_8), Condition.any());
        assertTrue(text(service(store).get()).contains("\"selic\""));
    }

    static final class MutableClock extends Clock {
        Instant now = Instant.parse("2026-12-15T12:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
