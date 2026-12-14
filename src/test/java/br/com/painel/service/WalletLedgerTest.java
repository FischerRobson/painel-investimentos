package br.com.painel.service;

import br.com.painel.model.Operation;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class WalletLedgerTest {

    private static Operation op(String id, String type, String assetClass, String ticker, double qty) {
        return new Operation(id, "2026-01-02", type, assetClass, ticker, qty, 10.0, null, null, null, null, null);
    }

    @Test
    void oddLotJoinsTheStandardLot() {
        WalletLedger.Derived d = WalletLedger.derive(List.of(
                op("1", "compra", "acao", "EGIE3", 50),
                op("2", "compra", "acao", "EGIE3F", 10),
                op("3", "compra", "acao", "VALE3F", 3),
                op("4", "venda", "acao", "VALE3F", 1),
                op("5", "compra", "exterior", "ABCD1F", 2)));
        assertEquals(Map.of("EGIE3", 60.0, "VALE3", 2.0, "ABCD1F", 2.0), d.stocks());
        assertTrue(d.governedTickers().containsAll(List.of("EGIE3", "EGIE3F", "VALE3", "VALE3F")));
    }
}
