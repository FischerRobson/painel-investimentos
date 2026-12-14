package br.com.painel.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

// One Tesouro Direto bond on the latest base date of the official CSV (Tesouro Transparente).
// index: "selic", "ipca", "pre" or "igpm". Rates in % p.a.; unit prices (PU) in reais. Buy = the investor invests; sell = redeems.
// The JSON keys stay in Portuguese: the frontend and the disk copy use them.
public record TreasuryBond(@JsonProperty("tipo") String type, @JsonProperty("vencimento") String maturity,
                           @JsonProperty("indexador") String index, @JsonProperty("jurosSemestrais") boolean semiannualCoupons,
                           @JsonProperty("taxaCompra") Double buyRate, @JsonProperty("taxaVenda") Double sellRate,
                           @JsonProperty("puCompra") Double buyPrice, @JsonProperty("puVenda") Double sellPrice,
                           @JsonProperty("puBase") Double basePrice) {
}
