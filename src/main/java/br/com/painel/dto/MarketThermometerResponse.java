package br.com.painel.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.List;

// ipca: monthly IPCA (%). cdi: daily CDI (% per day). selic: Selic target (% p.a.). focus: market expectations (null when Focus fails).
// The JSON keys stay in Portuguese: the frontend reads them as they are.
@JsonInclude(JsonInclude.Include.NON_NULL)
public record MarketThermometerResponse(List<RatePoint> ipca, List<RatePoint> cdi, List<RatePoint> selic,
                                        @JsonProperty("focusData") String focusDate, List<FocusPoint> focus,
                                        @JsonProperty("focusErro") String focusError) {
}
