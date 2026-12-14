package br.com.painel.service;

import br.com.painel.client.FocusClient;
import br.com.painel.dto.FocusPoint;
import br.com.painel.dto.MarketThermometerResponse;
import br.com.painel.dto.RatePoint;
import br.com.painel.util.ProviderCall;
import com.fasterxml.jackson.databind.JsonNode;
import io.quarkus.cache.CacheResult;
import jakarta.enterprise.context.ApplicationScoped;
import org.eclipse.microprofile.rest.client.inject.RestClient;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

@ApplicationScoped
public class MarketThermometerService {

    static final int HISTORY_YEARS = 10;

    private final BcbService bcb;
    private final FocusClient focus;

    public MarketThermometerService(BcbService bcb, @RestClient FocusClient focus) {
        this.bcb = bcb;
        this.focus = focus;
    }

    // The BCB series fail together (BcbService itself retries); Focus is separate and, if it fails, the page shows only actual data.
    @CacheResult(cacheName = "termometro")
    public MarketThermometerResponse data() {
        LocalDate start = LocalDate.now().minusYears(HISTORY_YEARS);
        List<RatePoint> ipca = bcb.series(BcbService.IPCA, start);
        List<RatePoint> cdi = bcb.series(BcbService.CDI, start);
        List<RatePoint> selic = bcb.series(BcbService.SELIC_META, start);
        String date = null, error = null;
        List<FocusPoint> expectations = null;
        try {
            List<FocusPoint> out = new ArrayList<>();
            date = latestFocus(out);
            expectations = out;
        } catch (RuntimeException e) {
            error = "Não consegui as expectativas do Boletim Focus agora.";
        }
        return new MarketThermometerResponse(ipca, cdi, selic, date, expectations, error);
    }

    // Only the latest Focus survey, for IPCA and Selic, in the current year and the two after it.
    String latestFocus(List<FocusPoint> out) {
        LocalDate cutoff = LocalDate.now().minusDays(60);
        JsonNode rows = ProviderCall.run("bcb-focus", "anuais IPCA/Selic desde " + cutoff,
                () -> focus.anuais(url("(Indicador eq 'IPCA' or Indicador eq 'Selic') and Data ge '" + cutoff + "'"), url("Data desc"), 300, "json"));
        return pickLatestSurvey(rows, LocalDate.now().getYear(), out);
    }

    private static String url(String odata) {
        return odata.replace(" ", "%20");
    }

    // Pure (testable): keeps the most recent survey and the current and following years.
    static String pickLatestSurvey(JsonNode rows, int currentYear, List<FocusPoint> out) {
        String latest = null;
        for (JsonNode r : rows.path("value")) {
            String d = r.path("Data").asText(null);
            if (d != null && (latest == null || d.compareTo(latest) > 0)) latest = d;
        }
        if (latest == null) return null;
        for (JsonNode r : rows.path("value")) {
            if (!latest.equals(r.path("Data").asText(null))) continue;
            // baseCalculo 0 = all participants (the survey's default); 1 = only those who updated in the last 30 days
            if (r.path("baseCalculo").asInt(0) != 0) continue;
            int year;
            try {
                year = Integer.parseInt(r.path("DataReferencia").asText());
            } catch (NumberFormatException e) {
                continue;
            }
            if (year < currentYear || year > currentYear + 2) continue;
            out.add(new FocusPoint(r.path("Indicador").asText(), String.valueOf(year),
                    number(r, "Mediana"), number(r, "Minimo"), number(r, "Maximo")));
        }
        out.sort(Comparator.comparing(FocusPoint::indicator).thenComparing(FocusPoint::year));
        return latest;
    }

    private static Double number(JsonNode r, String field) {
        JsonNode n = r.path(field);
        return n.isNumber() ? n.asDouble() : null;
    }
}
