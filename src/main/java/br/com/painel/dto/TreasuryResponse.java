package br.com.painel.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.List;

// date: base date of the rates (YYYY-MM-DD); the Tesouro publishes a few days late.
// stale: set when the source was down and the answer came from the last copy saved on disk (dd/MM HH:mm).
@JsonInclude(JsonInclude.Include.NON_NULL)
public record TreasuryResponse(@JsonProperty("data") String date, @JsonProperty("titulos") List<TreasuryBond> bonds, String stale) {
}
