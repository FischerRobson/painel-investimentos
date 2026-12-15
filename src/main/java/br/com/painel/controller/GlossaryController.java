package br.com.painel.controller;

import br.com.painel.service.GlossaryService;
import io.smallrye.common.annotation.RunOnVirtualThread;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

// Glossary (public, no token: general content, nothing from the user). Content comes from S3, see GlossaryService.
@Path("/api/glossario")
public class GlossaryController {

    private final GlossaryService glossary;

    public GlossaryController(GlossaryService glossary) {
        this.glossary = glossary;
    }

    @GET
    @RunOnVirtualThread
    @Produces(MediaType.APPLICATION_JSON + ";charset=UTF-8")
    public byte[] get() {
        return glossary.get();
    }
}
