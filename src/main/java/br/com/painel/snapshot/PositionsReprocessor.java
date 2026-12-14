package br.com.painel.snapshot;

import br.com.painel.dto.RatesResponse;
import br.com.painel.model.CurrencyHolding;
import br.com.painel.model.FixedIncome;
import br.com.painel.model.Operation;
import br.com.painel.model.Position;
import br.com.painel.model.PositionsDay;
import br.com.painel.model.PositionsDay.Line;
import br.com.painel.model.Snapshot;
import br.com.painel.model.Wallet;
import br.com.painel.repository.UserDataRepository;
import br.com.painel.repository.UserDataRepository.Versioned;
import br.com.painel.service.RatesService;
import br.com.painel.service.WalletLedger;
import br.com.painel.snapshot.PriceResolver.Priced;
import br.com.painel.util.Numbers;
import jakarta.enterprise.context.ApplicationScoped;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NavigableMap;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;

// "Reprocessar posições": recalculates only what the operations changed. Each asset with an operation is recalculated from
// the date of its first operation: before it, and for every asset without operations (or fixed income without operations), the
// saved line stays as it was. For what changes, the day's quantity comes from the operations up to it and the price is the one
// saved that day (or the last one saved for the same asset, marked as stale). Fixed income uses the same calculation as the
// snapshot. PnL and the day's change (ppv) follow the previous day. Vehicles and the snapshot's stale and missing price lists
// stay as they were; the snapshot is rewritten only on days whose positions changed.
@ApplicationScoped
public class PositionsReprocessor {

    private static final double EPS = 1e-9;

    // changed: days whose positions or totals changed
    public record Summary(String from, int days, int changed) {
    }

    private final UserDataRepository repository;
    private final RatesService rates;

    public PositionsReprocessor(UserDataRepository repository, RatesService rates) {
        this.repository = repository;
        this.rates = rates;
    }

    public Summary reprocess(String owner, LocalDate from) {
        Wallet wallet = repository.wallet(owner).map(Versioned::value).orElse(Wallet.EMPTY);
        List<Operation> ops = wallet.operations();
        WalletLedger.Derived governed = WalletLedger.derive(ops);
        // Days before the first operation of any asset do not change: read only from there
        LocalDate start = ops.stream().map(o -> LocalDate.parse(o.date())).min(Comparator.naturalOrder())
                .filter(d -> d.isBefore(from)).orElse(from);
        Map<LocalDate, PositionsDay> saved = new LinkedHashMap<>();
        for (LocalDate d : repository.positionDates(owner)) {
            if (!d.isBefore(start)) {
                repository.positions(owner, d).ifPresent(p -> saved.put(d, p));
            }
        }
        if (saved.isEmpty()) {
            return new Summary(from.toString(), 0, 0);
        }
        Optional<PositionsDay> before = repository.positionsBefore(owner, saved.keySet().iterator().next());
        // Date of each line's first operation (key as in the snapshot)
        Map<String, String> firstOp = new HashMap<>();
        for (Operation o : ops) {
            firstOp.merge(keyOf(o), o.date(), (a, b) -> a.compareTo(b) <= 0 ? a : b);
        }
        Map<String, Snapshot> history = repository.history(owner);
        RatesResponse curve = curveFor(wallet, governed);

        // Saved prices per asset, per date (without the days with no price)
        Map<String, NavigableMap<LocalDate, Line>> known = new HashMap<>();
        List<PositionsDay> all = new ArrayList<>(before.stream().toList());
        all.addAll(saved.values());
        for (PositionsDay day : all) {
            LocalDate d = LocalDate.parse(day.date());
            for (Line l : day.positions()) {
                if (!Boolean.TRUE.equals(l.missing()) && l.price() != null) {
                    known.computeIfAbsent(l.key(), k -> new TreeMap<>()).put(d, l);
                }
            }
        }

        List<Line> previous = before.map(PositionsDay::positions).orElse(List.of());
        String previousDate = before.map(PositionsDay::date).orElse(null);
        int changed = 0;
        for (Map.Entry<LocalDate, PositionsDay> e : saved.entrySet()) {
            LocalDate d = e.getKey();
            PositionsDay old = e.getValue();
            Map<String, Line> today = new HashMap<>();
            old.positions().forEach(l -> today.put(l.key(), l));
            List<Operation> until = ops.stream().filter(o -> o.date().compareTo(d.toString()) <= 0).toList();
            WalletLedger.Derived at = WalletLedger.derive(until);

            Lines lines = new Lines(previous);
            for (Map.Entry<String, Double> s : holdings(wallet.stocks(), governed.governedTickers(), at.stocks()).entrySet()) {
                String key = "stock:" + s.getKey();
                if (untouched(key, d, firstOp, today)) {
                    lines.keep(today.get(key));
                    continue;
                }
                Priced price = priceFor(known, key, d, today.get(key));
                lines.add("stock", key, s.getKey(), s.getValue(), price.unit(), price, currencyOf(today.get(key)), null, null);
            }
            for (Map.Entry<String, Double> c : holdings(wallet.crypto(), governed.governedTickers(), at.crypto()).entrySet()) {
                String key = "crypto:" + c.getKey();
                if (untouched(key, d, firstOp, today)) {
                    lines.keep(today.get(key));
                    continue;
                }
                Priced price = priceFor(known, key, d, today.get(key));
                lines.add("crypto", key, c.getKey(), c.getValue(), price.unit(), price, null, null, null);
            }
            for (Map.Entry<String, Double> c : currencies(wallet, governed, at).entrySet()) {
                String key = "fx:" + c.getKey();
                if (untouched(key, d, firstOp, today)) {
                    lines.keep(today.get(key));
                    continue;
                }
                Priced price = priceFor(known, key, d, today.get(key));
                lines.add("fx", key, c.getKey(), c.getValue(), price.unit(), price, null, null, null);
            }
            for (FixedIncome f : bonds(wallet, governed, at)) {
                String key = "fixedIncome:" + f.id();
                Line line = today.get(key);
                if (untouched(key, d, firstOp, today)) {
                    lines.keep(line);
                    continue;
                }
                double ratio;
                Priced price;
                Double gross, taxRate;
                if (curve != null) {
                    FixedIncomeCalculator.Value v = FixedIncomeCalculator.value(f, curve, d);
                    ratio = v.net() / f.invested();
                    price = new Priced(ratio, null, false);
                    gross = v.gross();
                    taxRate = v.taxRate();
                } else {
                    price = priceFor(known, key, d, line);
                    ratio = price.unit();
                    gross = line == null ? null : line.gross();
                    taxRate = line == null ? null : line.taxRate();
                }
                lines.add("fixedIncome", key, f.name(), f.invested(), ratio, price, null, gross, taxRate);
            }

            PositionsDay day = lines.day(d.toString(), previousDate, old.takenAt());
            boolean dayChanged = !day.equals(old);
            if (dayChanged) {
                repository.putPositions(owner, day);
                Snapshot oldSnapshot = history.get(d.toString());
                if (oldSnapshot != null) {
                    repository.putSnapshot(owner, d.toString(), snapshotOf(day, oldSnapshot));
                }
                changed++;
            }
            previous = day.positions();
            previousDate = day.date();
        }
        return new Summary(from.toString(), saved.size(), changed);
    }

    // Line that does not change: asset without operations, or with operations only after this day, and already saved
    private static boolean untouched(String key, LocalDate d, Map<String, String> firstOp, Map<String, Line> today) {
        if (!today.containsKey(key)) {
            return false;
        }
        String first = firstOp.get(key);
        return first == null || d.toString().compareTo(first) < 0;
    }

    // The snapshot line key for an operation
    private static String keyOf(Operation o) {
        return switch (o.assetClass()) {
            case "rf" -> "fixedIncome:" + o.ticker();
            case "moeda" -> "fx:" + o.ticker();
            case "cripto" -> "crypto:" + o.ticker();
            default -> "stock:" + o.ticker();
        };
    }

    // Quantities of the holdings on the day: the ones without operations keep the wallet's value, the others come from the
    // operations up to the day (a holding sold out by then is left out)
    private static Map<String, Double> holdings(List<Position> current, Set<String> governed, Map<String, Double> atDay) {
        Map<String, Double> out = new LinkedHashMap<>();
        for (Position p : current) {
            if (!governed.contains(p.ticker())) {
                out.put(p.ticker(), p.quantity());
            }
        }
        atDay.forEach((t, q) -> {
            if (q > EPS) {
                out.put(t, q);
            }
        });
        return out;
    }

    private static Map<String, Double> currencies(Wallet wallet, WalletLedger.Derived governed, WalletLedger.Derived at) {
        Map<String, Double> out = new LinkedHashMap<>();
        for (CurrencyHolding c : wallet.currencies()) {
            if (!governed.governedCurrencies().contains(c.code())) {
                out.put(c.code(), c.quantity());
            }
        }
        at.currencies().forEach((c, q) -> {
            if (q > EPS) {
                out.put(c, q);
            }
        });
        return out;
    }

    private static List<FixedIncome> bonds(Wallet wallet, WalletLedger.Derived governed, WalletLedger.Derived at) {
        List<FixedIncome> out = new ArrayList<>();
        for (FixedIncome f : wallet.fixedIncome()) {
            if (!governed.governedBonds().contains(f.id()) && f.invested() > EPS) {
                out.add(f);
            }
        }
        at.fixedIncome().values().stream().filter(f -> f.invested() > EPS).forEach(out::add);
        return out;
    }

    // Curve of the CDI and IPCA from the earliest start of any bond; null when there is no bond or no rates
    private RatesResponse curveFor(Wallet wallet, WalletLedger.Derived governed) {
        List<FixedIncome> all = new ArrayList<>(wallet.fixedIncome());
        all.addAll(governed.fixedIncome().values());
        if (all.isEmpty()) {
            return null;
        }
        LocalDate earliest = all.stream().map(f -> LocalDate.parse(f.start())).min(Comparator.naturalOrder()).orElseThrow();
        try {
            return rates.rates(earliest);
        } catch (RuntimeException e) {
            return null;
        }
    }

    // The price of a holding on the day: the one saved that day, else the nearest saved price of the same holding (stale)
    private static Priced priceFor(Map<String, NavigableMap<LocalDate, Line>> known, String key, LocalDate d, Line today) {
        if (today != null) {
            return new Priced(today.price() == null ? 0 : today.price(), today.staleSince(), Boolean.TRUE.equals(today.missing()));
        }
        NavigableMap<LocalDate, Line> prices = known.get(key);
        if (prices == null) {
            return new Priced(0, null, true);
        }
        Map.Entry<LocalDate, Line> near = prices.floorEntry(d) != null ? prices.floorEntry(d) : prices.ceilingEntry(d);
        return new Priced(near.getValue().price(), near.getKey().toString(), false);
    }

    private static String currencyOf(Line line) {
        return line == null ? null : line.currency();
    }

    // Same totals as the snapshot takes: the vehicles stay as they were
    private static Snapshot snapshotOf(PositionsDay day, Snapshot old) {
        double stocks = sum(day, "stock"), crypto = sum(day, "crypto"), currencies = sum(day, "fx"), fixedIncome = sum(day, "fixedIncome");
        double invested = stocks + fixedIncome + crypto + currencies;
        double vehicles = old.vehicles() == null ? 0 : old.vehicles();
        return new Snapshot(round(invested + vehicles), round(invested), round(stocks), round(fixedIncome), round(crypto), round(currencies),
                old.vehicles(), old.stale(), old.missing(), old.takenAt());
    }

    private static double sum(PositionsDay day, String kind) {
        return day.positions().stream().filter(l -> kind.equals(l.kind())).mapToDouble(Line::pv).sum();
    }

    private static double round(double v) {
        return Numbers.round(v, 2);
    }
}
