package br.com.painel.service;

import br.com.painel.dto.TreasuryResponse;
import br.com.painel.dto.TreasuryBond;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.io.BufferedReader;
import java.io.StringReader;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TreasuryServiceTest {

    private static final String HEADER = "Tipo Titulo;Data Vencimento;Data Base;Taxa Compra Manha;Taxa Venda Manha;PU Compra Manha;PU Venda Manha;PU Base Manha\n";

    private static TreasuryResponse parse(String csv) throws Exception {
        return TreasuryService.parse(new BufferedReader(new StringReader(csv)));
    }

    @Test
    void readsOnlyTheLatestBlockAndStopsAtAnOlderDate() throws Exception {
        TreasuryResponse r = parse(HEADER
                + "Tesouro Selic;01/03/2031;19/11/2026;0,11;0,12;20251,92;20232,91;20232,91\n"
                + "Tesouro IPCA+ com Juros Semestrais;15/05/2035;19/11/2026;7,81;7,93;4283,66;4248,81;4248,81\n"
                + "Tesouro Prefixado;01/01/2029;19/11/2026;15,04;15,16;746,01;743,97;743,97\n"
                + "Tesouro Selic;01/03/2031;18/11/2026;0,10;0,11;20240,00;20220,00;20220,00\n"
                + "broken line that should not even be read\n");
        assertEquals("2026-11-19", r.date());
        assertNull(r.stale());
        assertEquals(3, r.bonds().size());
        // sorted by type and maturity
        assertEquals(new TreasuryBond("Tesouro IPCA+ com Juros Semestrais", "2035-05-15", "ipca", true,
                7.81, 7.93, 4283.66, 4248.81, 4248.81), r.bonds().get(0));
        TreasuryBond fixed = r.bonds().get(1);
        assertEquals("pre", fixed.index());
        assertFalse(fixed.semiannualCoupons());
        assertEquals(15.04, fixed.buyRate());
        assertEquals("selic", r.bonds().get(2).index());
        assertEquals(0.11, r.bonds().get(2).buyRate());
    }

    @Test
    void inAscendingOrderKeepsTheLastDate() throws Exception {
        TreasuryResponse r = parse(HEADER
                + "Tesouro Prefixado;01/01/2008;05/01/2004;15,50;15,60;700,00;699,00;699,00\n"
                + "Tesouro Prefixado;01/01/2029;18/11/2026;15,00;15,12;745,00;742,00;742,00\n"
                + "Tesouro Prefixado;01/01/2029;19/11/2026;15,04;15,16;746,01;743,97;743,97\n"
                + "Tesouro Renda+ Aposentadoria Extra;15/12/2049;19/11/2026;7,64;7,76;1999,29;1974,09;1974,09\n");
        assertEquals("2026-11-19", r.date());
        assertEquals(2, r.bonds().size());
        assertEquals("ipca", r.bonds().get(1).index());
    }

    @Test
    void emptyFieldsBecomeNullAndColumnsAreReadByName() throws Exception {
        TreasuryResponse r = parse("﻿Data Base;Tipo Titulo;Data Vencimento;Taxa Compra Manha;Taxa Venda Manha;PU Compra Manha;PU Venda Manha;PU Base Manha\r\n"
                + "19/11/2026;Tesouro IGPM+ com Juros Semestrais;01/01/2031;;7,75;;8089,65;8089,65\r\n");
        TreasuryBond t = r.bonds().get(0);
        assertEquals("igpm", t.index());
        assertTrue(t.semiannualCoupons());
        assertNull(t.buyRate());
        assertEquals(7.75, t.sellRate());
    }

    @Test
    void otherFormatFailsWithAClearMessage() {
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> parse("Titulo;Vencimento;Data\nx;y;z\n"));
        assertTrue(e.getMessage().contains("Tipo Titulo"));
        assertThrows(IllegalStateException.class, () -> parse(""));
        assertThrows(IllegalStateException.class, () -> parse(HEADER));
    }

    @Test
    void jsonKeysStayInPortuguese() throws Exception {
        TreasuryResponse r = new TreasuryResponse("2026-11-19", java.util.List.of(new TreasuryBond("Tesouro Prefixado", "2029-01-01", "pre",
                false, 15.04, 15.16, 746.01, 743.97, 743.97)), null);
        String json = new ObjectMapper().writeValueAsString(r);
        assertEquals("{\"data\":\"2026-11-19\",\"titulos\":[{\"tipo\":\"Tesouro Prefixado\",\"vencimento\":\"2029-01-01\",\"indexador\":\"pre\","
                + "\"jurosSemestrais\":false,\"taxaCompra\":15.04,\"taxaVenda\":15.16,\"puCompra\":746.01,\"puVenda\":743.97,\"puBase\":743.97}]}", json);
        assertEquals(r, new ObjectMapper().readValue(json, TreasuryResponse.class)); // the disk copy reads back
    }
}
