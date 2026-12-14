package br.com.painel.config;

import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;
import io.smallrye.config.WithName;

import java.util.Optional;

@ConfigMapping(prefix = "painel")
public interface AppConfig {

    Brapi brapi();

    Storage storage();

    Auth auth();

    Snapshot snapshot();

    Cache cache();

    @WithDefault("cache_taxas.json")
    String ratesCacheFile();

    @WithDefault("cache_cambio.json")
    String fxCacheFile();

    @WithName("tesouro-cache-file")
    @WithDefault("cache_tesouro.json")
    String treasuryCacheFile();

    interface Auth {
        Optional<String> configParam();
    }

    interface Storage {
        @WithDefault("file")
        String type();

        @WithDefault("data")
        String dir();

        Optional<String> bucket();

        @WithDefault("default")
        String owner();
    }

    // Copy of the external API answers (AssetCache). file = local folder; s3 = cache bucket (see the SAM template)
    interface Cache {
        @WithDefault("file")
        String type();

        @WithDefault("data/cache")
        String dir();

        Optional<String> bucket();
    }

    interface Brapi {
        Optional<String> token();
    }

    interface Snapshot {
        @WithDefault("0 0 18 * * ?")
        String cron();

        @WithDefault("America/Sao_Paulo")
        String zone();

        Optional<String> token();

        @WithDefault("false")
        boolean requireToken();
    }
}
