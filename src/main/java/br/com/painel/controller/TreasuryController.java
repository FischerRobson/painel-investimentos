package br.com.painel.controller;

import br.com.painel.dto.ErrorResponse;
import br.com.painel.service.TreasuryService;
import io.smallrye.common.annotation.RunOnVirtualThread;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

@Path("/api/tesouro")
@Produces(MediaType.APPLICATION_JSON)
public class TreasuryController {

    private final TreasuryService treasury;

    public TreasuryController(TreasuryService treasury) {
        this.treasury = treasury;
    }

    @GET
    @RunOnVirtualThread
    public Object bonds() {
        try {
            return treasury.bonds();
        } catch (RuntimeException e) {
            return new ErrorResponse("Tesouro Direto indisponível: " + e.getMessage());
        }
    }
}
