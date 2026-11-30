package br.com.painel.controller;

import br.com.painel.dto.ErrorResponse;
import br.com.painel.service.CurrentUser;
import br.com.painel.service.WalletService;
import br.com.painel.snapshot.PositionsReprocessor;
import io.smallrye.common.annotation.RunOnVirtualThread;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;

// Positions saved by the daily snapshot (one file per B3 trading day)
@Path("/api/positions")
@Produces(MediaType.APPLICATION_JSON)
public class PositionsController {

    private final WalletService service;
    private final PositionsReprocessor reprocessor;
    private final CurrentUser user;

    public PositionsController(WalletService service, PositionsReprocessor reprocessor, CurrentUser user) {
        this.service = service;
        this.reprocessor = reprocessor;
        this.user = user;
    }

    // Days with saved positions, oldest first ("AAAA-MM-DD")
    @GET
    @RunOnVirtualThread
    public List<String> dates() {
        return service.positionDates();
    }

    @GET
    @Path("/{date}")
    @RunOnVirtualThread
    public Response day(@PathParam("date") String date) {
        LocalDate day;
        try {
            day = LocalDate.parse(date);
        } catch (DateTimeParseException e) {
            return Response.status(Response.Status.BAD_REQUEST).entity(new ErrorResponse("data inválida")).build();
        }
        return service.positions(day)
                .map(p -> Response.ok(p).build())
                .orElseGet(() -> Response.status(Response.Status.NOT_FOUND).entity(new ErrorResponse("sem posições salvas neste dia")).build());
    }

    // Recalculates the saved days from `from` ("AAAA-MM-DD") on, with the operations registered so far
    @POST
    @Path("/reprocess")
    @RunOnVirtualThread
    public Response reprocess(@QueryParam("from") String from) {
        LocalDate day;
        try {
            day = LocalDate.parse(from);
        } catch (DateTimeParseException | NullPointerException e) {
            return Response.status(Response.Status.BAD_REQUEST).entity(new ErrorResponse("data inválida")).build();
        }
        return Response.ok(reprocessor.reprocess(user.id(), day)).build();
    }
}
