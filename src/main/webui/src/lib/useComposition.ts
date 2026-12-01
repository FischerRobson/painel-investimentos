import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getJson } from "./api";
import { CRYPTO_ERROR, useCryptoPrices } from "./useCryptoPrices";
import { usePortfolio } from "./carteira";
import { useExchangeRates } from "./cambio";
import { useBelongingPrices } from "./bens";
import { useFixedIncome } from "./dados";
import { montarComposicao, type Composicao, type ItemAtivo, type Posicao } from "./composicao";
import { todayIso } from "./todayIso";

export function useComposition() {
  const carteira = usePortfolio();
  const doc = carteira.doc;
  const acoes = (doc?.acoesFiis ?? []) as Posicao[];
  const criptoW = (doc?.cripto ?? []) as Posicao[];

  // Cotações de 1 mês (só a brapi, a consulta mais barata). Remover um ativo não busca de novo; um ticker novo busca todos.
  const tickers = acoes.map(w => w.t);
  const [pedidos, setPedidos] = useState<string[]>([]);
  const faltaTicker = tickers.some(t => !pedidos.includes(t));
  useEffect(() => { if (faltaTicker) setPedidos(tickers); }, [faltaTicker, tickers.join(",")]);
  const dados = useQuery({
    queryKey: ["data", "1mo", pedidos.join(",")],
    enabled: pedidos.length > 0,
    queryFn: () => getJson<{ items: ItemAtivo[] }>(`/api/data?range=1mo&symbols=${encodeURIComponent(pedidos.join(","))}`),
    placeholderData: prev => prev, // ticker novo: os outros continuam na tela até chegar a resposta
  });
  const ativos = Object.fromEntries((dados.data?.items ?? []).map(it => [it.ticker, it]));

  const coins = criptoW.map(c => c.t);
  const cripto = useCryptoPrices(coins);
  const erroCripto = cripto.failed ? CRYPTO_ERROR : null;

  const precisaFx = !!doc?.moedas?.length || Object.values(ativos).some(it => it.currency && it.currency !== "BRL");
  const cambio = useExchangeRates(30, precisaFx);
  const rf = useFixedIncome();
  const bens = useBelongingPrices();

  const composicao: Composicao | null = doc ? montarComposicao({
    doc, ativos, cripto: cripto.prices ?? {}, fx: cambio.data, rates: rf.rates, hoje: todayIso(), valorBem: bens.valor,
  }) : null;
  // Tudo o que entra no valor da carteira já chegou (ou falhou): só então os gráficos buscam os históricos
  const pronta = !(tickers.length && (!pedidos.length || dados.isPending)) && !cripto.loading
    && !(rf.titulos.length && !rf.rates && !rf.ratesErr) && !(precisaFx && cambio.isPending);

  // itens: as cotações de 1 mês já buscadas, que os gráficos de 30 dias reaproveitam sem gastar a brapi de novo
  return { carteira, doc, composicao, pronta, erroCripto, rf, itens: dados.data?.items ?? [] };
}
