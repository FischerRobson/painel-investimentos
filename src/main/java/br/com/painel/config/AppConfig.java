package br.com.painel.config;

import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;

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
    @WithDefault("cache_tesouro.json")
    String tesouroCacheFile();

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

    // Cópia das respostas das APIs externas (AssetCache). file = pasta local; s3 = bucket de cache (ver SAM template)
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
