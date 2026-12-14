package br.com.painel.controller;

import br.com.painel.dto.ErrorResponse;
import br.com.painel.dto.Point;
import br.com.painel.service.YahooService;
import br.com.painel.util.Tickers;
import com.fasterxml.jackson.annotation.JsonProperty;
import io.smallrye.common.annotation.RunOnVirtualThread;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import java.time.Instant;
import java.time.ZoneId;
import java.util.List;

// Close of every trading day in the last 2 years for a B3 stock, FII, ETF or BDR (Position page)
@Path("/api/precos")
@Produces(MediaType.APPLICATION_JSON)
public class ClosingPricesController {

    private static final ZoneId ZONE = ZoneId.of("America/Sao_Paulo");

    public record ClosingPrice(@JsonProperty("data") String date, @JsonProperty("fechamento") double close) {
    }

    private final YahooService yahoo;

    public ClosingPricesController(YahooService yahoo) {
        this.yahoo = yahoo;
    }

    @GET
    @Path("/{ticker}")
    @RunOnVirtualThread
    public Response closes(@PathParam("ticker") String ticker) {
        if (!Tickers.isB3(ticker)) {
            return Response.status(Response.Status.BAD_REQUEST).entity(new ErrorResponse("só ativos da B3")).build();
        }
        List<Point> points = yahoo.closes(ticker + ".SA");
        List<ClosingPrice> days = points.stream()
                .map(p -> new ClosingPrice(Instant.ofEpochMilli(p.t()).atZone(ZONE).toLocalDate().toString(), p.v()))
                .toList();
        return Response.ok(days).build();
    }
}
