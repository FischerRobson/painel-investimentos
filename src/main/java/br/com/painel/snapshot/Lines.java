package br.com.painel.snapshot;

import br.com.painel.model.PositionsDay;
import br.com.painel.model.PositionsDay.Line;
import br.com.painel.snapshot.PriceResolver.Priced;
import br.com.painel.util.Numbers;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

// The day's lines, each compared with the same holding (same key) on the previous saved day
final class Lines {
    private final Map<String, Line> previous;
    private final List<Line> lines = new ArrayList<>();

    Lines(List<Line> previous) {
        this.previous = previous.stream().collect(Collectors.toMap(Line::key, l -> l, (a, b) -> a));
    }

    void add(String kind, String key, String asset, double notional, double unit, Priced price, String currency, Double gross, Double taxRate) {
        Line before = previous.get(key);
        double pv = round(notional * unit);
        double ppv = before == null || before.pv() == null ? 0 : before.pv();
        Double pnl;
        if (price.missing()) {
            pnl = null; // no price today
        } else if (before == null) {
            pnl = 0.0; // not held on the previous day
        } else if (Boolean.TRUE.equals(before.missing()) || before.price() == null || before.notional() == null) {
            pnl = null; // no price on the previous day
        } else {
            pnl = round(before.notional() * (unit - before.price()));
        }
        lines.add(new Line(kind, key, asset, notional, Numbers.round(unit, 8), pv, ppv, pnl, currency,
                gross == null ? null : round(gross), taxRate, price.staleSince(), price.missing() ? Boolean.TRUE : null));
    }

    // The saved line as it is (an asset the operations did not change)
    void keep(Line line) {
        lines.add(line);
    }

    PositionsDay day(String date, String previousDate, String takenAt) {
        double pv = lines.stream().mapToDouble(Line::pv).sum();
        double ppv = lines.stream().mapToDouble(Line::ppv).sum();
        double pnl = lines.stream().filter(l -> l.pnl() != null).mapToDouble(Line::pnl).sum();
        return new PositionsDay(date, previousDate, takenAt, lines, new PositionsDay.Totals(round(pv), round(ppv), round(pnl)));
    }

    private static double round(double v) {
        return Numbers.round(v, 2);
    }
}
