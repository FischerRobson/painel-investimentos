package br.com.painel.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

// Market expectation for one year (year-end IPCA or Selic) from the latest Focus survey. Not actual data.
@JsonInclude(JsonInclude.Include.NON_NULL)
public record FocusPoint(@JsonProperty("indicador") String indicator, @JsonProperty("ano") String year,
                         @JsonProperty("mediana") Double median, @JsonProperty("minimo") Double min,
                         @JsonProperty("maximo") Double max) {
}
