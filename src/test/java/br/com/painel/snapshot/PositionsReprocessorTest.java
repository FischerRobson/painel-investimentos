package br.com.painel.snapshot;

import br.com.painel.model.Operation;
import br.com.painel.model.Position;
import br.com.painel.model.PositionsDay;
import br.com.painel.model.PositionsDay.Line;
import br.com.painel.model.Snapshot;
import br.com.painel.model.Wallet;
import br.com.painel.repository.DocumentStore.Condition;
import br.com.painel.repository.FileDocumentStore;
import br.com.painel.repository.UserDataRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class PositionsReprocessorTest {

    private static final String OWNER = "user-1";

    @TempDir
    Path dir;

    private UserDataRepository repository;

    @BeforeEach
    void setUp() {
        repository = new UserDataRepository(new FileDocumentStore(dir), new ObjectMapper());
        // Buys of 5 PETR4 on Nov 2 and Nov 4, entered after those days were already saved
        Operation first = new Operation("o1", "2026-11-02", "compra", "acao", "PETR4", 5.0, 40.0, 0.0, null, null, null, null);
        Operation second = new Operation("o2", "2026-11-04", "compra", "acao", "PETR4", 5.0, 42.0, 0.0, null, null, null, null);
        repository.saveWallet(OWNER, new Wallet(List.of(new Position("PETR4", 10.0), new Position("VALE3", 3.0)), null, null, null, null, null,
                List.of(first, second), null), Condition.any());
        // Days saved before the entry: Nov 2 without a position; Nov 3 with 5 at 41; Nov 4 with 10 at 42
        save("2026-11-02", null, List.of(vale3(99.0)));
        save("2026-11-03", "2026-11-02", List.of(new Line("stock", "stock:PETR4", "PETR4", 5.0, 41.0, 205.0, 0.0, 0.0, null, null, null, null, null), vale3(99.0)));
        save("2026-11-04", "2026-11-03", List.of(new Line("stock", "stock:PETR4", "PETR4", 10.0, 42.0, 420.0, 0.0, 0.0, null, null, null, null, null), vale3(99.0)));
        for (String d : List.of("2026-11-02", "2026-11-03", "2026-11-04")) {
            repository.putSnapshot(OWNER, d, new Snapshot(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, List.of(), List.of(), d + "T21:00:00Z"));
        }
    }

    @Test
    void recalculatesDaysWithTheOperationsOfEachDay() {
        PositionsReprocessor.Summary s = new PositionsReprocessor(repository, null).reprocess(OWNER, LocalDate.parse("2026-11-02"));

        assertEquals(new PositionsReprocessor.Summary("2026-11-02", 3, 3), s);
        // Nov 2: 5 shares (the Nov 2 buy already counts that day), no price saved that day: uses Nov 3's, marked as stale
        Line day2 = line("2026-11-02", "stock:PETR4");
        assertEquals(5.0, day2.notional(), 1e-9);
        assertEquals(205.0, day2.pv(), 1e-9);
        assertEquals("2026-11-03", day2.staleSince());
        // Nov 3: the same 5 shares at 41; the change from Nov 2 is zero
        assertEquals(205.0, line("2026-11-03", "stock:PETR4").pv(), 1e-9);
        assertEquals(205.0, line("2026-11-03", "stock:PETR4").ppv(), 1e-9);
        // Nov 4: 10 shares at 42; the change is that of the 5 shares held the day before (42 − 41)
        Line day4 = line("2026-11-04", "stock:PETR4");
        assertEquals(10.0, day4.notional(), 1e-9);
        assertEquals(420.0, day4.pv(), 1e-9);
        assertEquals(205.0, day4.ppv(), 1e-9);
        assertEquals(5.0, day4.pnl(), 1e-9);
        // The snapshot totals follow the positions
        // 502 = 205 of PETR4 + 297 of VALE3 (no operations, so unchanged); 717 = 420 + 297
        assertEquals(502.0, repository.history(OWNER).get("2026-11-02").stocks(), 1e-9);
        assertEquals(717.0, repository.history(OWNER).get("2026-11-04").stocks(), 1e-9);
        assertEquals(717.0, repository.history(OWNER).get("2026-11-04").invested(), 1e-9);
    }

    // VALE3 has no operations: the saved line stays exactly as it was, even with a price the calculation would not give
    @Test
    void assetsWithoutOperationsAreNotRecalculated() {
        new PositionsReprocessor(repository, null).reprocess(OWNER, LocalDate.parse("2026-11-02"));
        for (String d : List.of("2026-11-02", "2026-11-03", "2026-11-04")) {
            assertEquals(vale3(99.0), line(d, "stock:VALE3"));
        }
    }

    @Test
    void secondRunChangesNothing() {
        PositionsReprocessor reprocessor = new PositionsReprocessor(repository, null);
        reprocessor.reprocess(OWNER, LocalDate.parse("2026-11-02"));
        assertEquals(new PositionsReprocessor.Summary("2026-11-02", 3, 0), reprocessor.reprocess(OWNER, LocalDate.parse("2026-11-02")));
    }

    // An operation dated before the requested start also affects its days: the start moves back to it
    @Test
    void operationBeforeTheStartReachesItsDays() {
        new PositionsReprocessor(repository, null).reprocess(OWNER, LocalDate.parse("2026-11-04"));
        assertEquals(5.0, line("2026-11-02", "stock:PETR4").notional(), 1e-9);
        assertEquals(10.0, line("2026-11-04", "stock:PETR4").notional(), 1e-9);
    }

    private void save(String date, String previousDate, List<Line> lines) {
        repository.putPositions(OWNER, new PositionsDay(date, previousDate, date + "T21:00:00Z", lines,
                new PositionsDay.Totals(lines.stream().mapToDouble(Line::pv).sum(), 0, 0)));
    }

    private static Line vale3(double price) {
        return new Line("stock", "stock:VALE3", "VALE3", 3.0, price, 3 * price, 0.0, 0.0, null, null, null, null, null);
    }

    private Line line(String date, String key) {
        return repository.positions(OWNER, LocalDate.parse(date)).orElseThrow().positions().stream()
                .filter(l -> l.key().equals(key)).findFirst().orElseThrow();
    }
}
