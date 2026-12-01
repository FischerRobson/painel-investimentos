package br.com.painel.controller;

import br.com.painel.dto.ErrorResponse;
import br.com.painel.service.AssetCache;
import io.quarkus.cache.CacheManager;
import io.smallrye.common.annotation.RunOnVirtualThread;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

import java.util.List;

// Cache das cotações e dos ativos: idade para a tela e botão "limpar". Limpar apaga o arquivo no S3 e também a memória
// (Caffeine) de cada fonte, senão a próxima consulta ainda devolveria o valor antigo.
@Path("/api/cache/ativos")
@Produces(MediaType.APPLICATION_JSON)
public class AssetCacheController {

    // mesmos nomes dos @CacheResult das fontes de ativos (ver application.properties)
    static final List<String> MEMORIA = List.of("brapi-quote", "yahoo-chart", "yahoo-closes", "yahoo-history",
            "crypto", "fundamentus", "fipe-price");

    private final AssetCache assets;
    private final CacheManager memory;

    public AssetCacheController(AssetCache assets, CacheManager memory) {
        this.assets = assets;
        this.memory = memory;
    }

    @GET
    @RunOnVirtualThread
    public Object status() {
        try {
            return assets.status();
        } catch (RuntimeException e) {
            return new ErrorResponse(e.getMessage());
        }
    }

    @DELETE
    @RunOnVirtualThread
    public Object clear() {
        try {
            assets.clear();
            MEMORIA.forEach(nome -> memory.getCache(nome).ifPresent(c -> c.invalidateAll().await().indefinitely()));
            return assets.status();
        } catch (RuntimeException e) {
            return new ErrorResponse(e.getMessage());
        }
    }
}
