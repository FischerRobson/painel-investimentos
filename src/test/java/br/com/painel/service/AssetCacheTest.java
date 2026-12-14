package br.com.painel.service;

import br.com.painel.dto.Point;
import br.com.painel.repository.DocumentStore;
import br.com.painel.repository.FileDocumentStore;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AssetCacheTest {

    private static final TypeReference<List<Point>> POINTS = new TypeReference<>() {
    };
    private static final Duration TTL = Duration.ofHours(6);

    @TempDir
    Path dir;

    private final TestClock clock = new TestClock();

    private AssetCache cache(Path folder) {
        return new AssetCache(new FileDocumentStore(folder), new ObjectMapper(), clock);
    }

    private static List<Point> prices(double v) {
        return List.of(new Point(1_000L, v));
    }

    @Test
    void servesFreshEntryWithoutCallingTheSource() {
        AssetCache cache = cache(dir);
        AtomicInteger calls = new AtomicInteger();

        List<Point> first = cache.get("brapi:quote:PETR4", TTL, POINTS, () -> {
            calls.incrementAndGet();
            return prices(38.5);
        });
        clock.advance(Duration.ofHours(5));
        List<Point> second = cache.get("brapi:quote:PETR4", TTL, POINTS, () -> {
            calls.incrementAndGet();
            return prices(99.0);
        });

        assertEquals(1, calls.get());
        assertEquals(first, second);
    }

    @Test
    void callsTheSourceAgainWhenTheEntryExpires() {
        AssetCache cache = cache(dir);
        cache.get("k", TTL, POINTS, () -> prices(1));

        clock.advance(Duration.ofHours(7));
        List<Point> fresh = cache.get("k", TTL, POINTS, () -> prices(2));

        assertEquals(prices(2), fresh);
    }

    @Test
    void survivesARestartLikeAColdStart() {
        cache(dir).get("k", TTL, POINTS, () -> prices(3));

        // another instance (another Lambda environment) reads the same file
        AssetCache coldStart = cache(dir);
        List<Point> value = coldStart.get("k", TTL, POINTS, () -> {
            throw new AssertionError("não devia consultar a fonte");
        });

        assertEquals(prices(3), value);
    }

    @Test
    void servesTheOldCopyWhenTheSourceFails() {
        AssetCache cache = cache(dir);
        cache.get("k", TTL, POINTS, () -> prices(4));

        clock.advance(Duration.ofDays(2));
        List<Point> value = cache.get("k", TTL, POINTS, () -> {
            throw new IllegalStateException("provider down");
        });

        assertEquals(prices(4), value);
    }

    @Test
    void rethrowsWhenSourceFailsAndNothingWasSaved() {
        AssetCache cache = cache(dir);

        assertThrows(IllegalStateException.class, () -> cache.get("k", TTL, POINTS, () -> {
            throw new IllegalStateException("provider down");
        }));
    }

    @Test
    void doesNotServeACopyOlderThanTheRetention() {
        AssetCache cache = cache(dir);
        cache.get("k", TTL, POINTS, () -> prices(5));

        clock.advance(AssetCache.RETENTION.plusDays(1));

        assertThrows(IllegalStateException.class, () -> cache.get("k", TTL, POINTS, () -> {
            throw new IllegalStateException("provider down");
        }));
    }

    @Test
    void prunesEntriesOlderThanTheRetentionWhenWriting() {
        AssetCache cache = cache(dir);
        cache.get("antiga", TTL, POINTS, () -> prices(6));

        clock.advance(AssetCache.RETENTION.plusDays(1));
        cache.get("nova", TTL, POINTS, () -> prices(7)); // the write prunes the "antiga" entry

        // without pruning the "antiga" entry would still serve as fallback; with it, the source being down has nothing to return
        assertThrows(IllegalStateException.class, () -> cache.get("antiga", TTL, POINTS, () -> {
            throw new IllegalStateException("provider down");
        }));
    }

    @Test
    void recreatesACorruptFile() throws Exception {
        new FileDocumentStore(dir).write(AssetCache.FILE, "não é json".getBytes(StandardCharsets.UTF_8), DocumentStore.Condition.any());
        AssetCache cache = cache(dir);

        List<Point> value = cache.get("k", TTL, POINTS, () -> prices(8));

        assertEquals(prices(8), value);
        assertEquals(prices(8), cache.get("k", TTL, POINTS, () -> {
            throw new AssertionError("devia estar no cache");
        }));
    }

    @Test
    void doesNotOverwriteTheFileWhenItCannotBeRead() {
        AtomicInteger writes = new AtomicInteger();
        DocumentStore broken = new DocumentStore() {
            @Override
            public Optional<Document> read(String key) {
                throw new IllegalStateException("S3 indisponível");
            }

            @Override
            public String write(String key, byte[] body, Condition condition) {
                writes.incrementAndGet();
                return "v";
            }

            @Override
            public List<String> listFolders(String prefix) {
                return List.of();
            }

            @Override
            public List<String> listFiles(String prefix) {
                return List.of();
            }
        };
        AssetCache cache = new AssetCache(broken, new ObjectMapper(), clock);

        // the fetch works even when the cache cannot be read, and the file is not rewritten (that could erase the other entries)
        assertEquals(prices(9), cache.get("k", TTL, POINTS, () -> prices(9)));
        assertEquals(0, writes.get());
    }

    @Test
    void readsBackAValueSavedWithPut() {
        AssetCache cache = cache(dir);
        cache.put("k", prices(10));

        assertEquals(prices(10), cache.get("k", TTL, POINTS, () -> {
            throw new AssertionError("devia estar no cache");
        }));
    }

    @Test
    void statusReportsAgeOfOldestAndNewestWithinRetention() {
        AssetCache cache = cache(dir);
        cache.put("a", prices(11));
        long antiga = clock.millis();
        clock.advance(Duration.ofHours(2));
        cache.put("b", prices(12));
        long recente = clock.millis();

        AssetCache.Status status = cache.status();

        assertEquals(2, status.itens());
        assertEquals(antiga, status.maisAntiga());
        assertEquals(recente, status.maisRecente());

        clock.advance(AssetCache.RETENTION.plusDays(1));
        assertEquals(0, cache.status().itens());
    }

    @Test
    void clearEmptiesTheCopiesSoTheNextCallGoesToTheSource() {
        AssetCache cache = cache(dir);
        cache.put("k", prices(13));

        cache.clear();

        assertEquals(0, cache.status().itens());
        assertEquals(prices(14), cache.get("k", TTL, POINTS, () -> prices(14)));
    }

    static final class TestClock extends Clock {
        private Instant now = Instant.parse("2026-12-01T12:00:00Z");

        void advance(Duration d) {
            now = now.plus(d);
        }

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
