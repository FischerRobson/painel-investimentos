package br.com.painel.controller;

import br.com.painel.dto.ErrorResponse;
import br.com.painel.service.MarketThermometerService;
import io.smallrye.common.annotation.RunOnVirtualThread;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

@Path("/api/termometro")
@Produces(MediaType.APPLICATION_JSON)
public class MarketThermometerController {

    private final MarketThermometerService thermometer;

    public MarketThermometerController(MarketThermometerService thermometer) {
        this.thermometer = thermometer;
    }

    @GET
    @RunOnVirtualThread
    public Object data() {
        try {
            return thermometer.data();
        } catch (RuntimeException e) {
            return new ErrorResponse("Banco Central indisponível: " + e.getMessage());
        }
    }
}
