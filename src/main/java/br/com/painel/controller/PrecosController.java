package br.com.painel.controller;

import br.com.painel.dto.ErrorResponse;
import br.com.painel.dto.Point;
import br.com.painel.service.YahooService;
import br.com.painel.util.Tickers;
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

// Fechamento de cada pregão dos últimos 2 anos de uma ação, FII, ETF ou BDR da B3 (tela Posição)
@Path("/api/precos")
@Produces(MediaType.APPLICATION_JSON)
public class PrecosController {

    private static final ZoneId ZONA = ZoneId.of("America/Sao_Paulo");

    public record Fechamento(String data, double fechamento) {
    }

    private final YahooService yahoo;

    public PrecosController(YahooService yahoo) {
        this.yahoo = yahoo;
    }

    @GET
    @Path("/{ticker}")
    @RunOnVirtualThread
    public Response closes(@PathParam("ticker") String ticker) {
        if (!Tickers.isB3(ticker)) {
            return Response.status(Response.Status.BAD_REQUEST).entity(new ErrorResponse("só ativos da B3")).build();
        }
        List<Point> pontos = yahoo.closes(ticker + ".SA");
        List<Fechamento> dias = pontos.stream()
                .map(p -> new Fechamento(Instant.ofEpochMilli(p.t()).atZone(ZONA).toLocalDate().toString(), p.v()))
                .toList();
        return Response.ok(dias).build();
    }
}
