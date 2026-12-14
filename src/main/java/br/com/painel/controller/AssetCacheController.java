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

// Quote and asset cache: its age for the page and a "clear" button. Clearing deletes the S3 file and also each source's
// in-memory cache (Caffeine), otherwise the next query would still return the old value.
@Path("/api/cache/ativos")
@Produces(MediaType.APPLICATION_JSON)
public class AssetCacheController {

    // same names as the asset sources' @CacheResult (see application.properties)
    static final List<String> MEMORY_CACHES = List.of("brapi-quote", "yahoo-chart", "yahoo-closes", "yahoo-history",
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
            MEMORY_CACHES.forEach(name -> memory.getCache(name).ifPresent(c -> c.invalidateAll().await().indefinitely()));
            return assets.status();
        } catch (RuntimeException e) {
            return new ErrorResponse(e.getMessage());
        }
    }
}
