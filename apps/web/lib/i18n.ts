"use client";

import { useCallback, useEffect, useState } from "react";

export const LANGUAGES = ["en", "es", "fr", "de"] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<Language, string> = {
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
};

const en = {
  home: "PulseEdge home",
  streamLive: "STREAM LIVE",
  connecting: "CONNECTING…",
  offline: "OFFLINE",
  heroKicker: "CEX OPPORTUNITY MONITOR · V1",
  heroLine1: "Market edges,",
  heroLine2: "as they happen.",
  lede: "Fee-adjusted bid/ask gaps monitored continuously across six exchanges. Monitoring only — no automated execution.",
  demoMode: "DEMO MODE",
  liveData: "LIVE DATA",
  entryThreshold: "Entry threshold",
  exitThreshold: "Exit below 0.40% after 750 ms",
  monitoringSummary: "Monitoring summary",
  activeOpportunities: "Active opportunities",
  shownTop20: "{count} shown in the top 20",
  bestNetGain: "Best net gain",
  waiting: "waiting",
  hourlyCaptures: "Hourly captures",
  averageNet: "{value} average net",
  calculating: "calculating",
  cumulativeToday: "Cumulative gain today",
  fixedBase: "fixed 100 USD base",
  exchangeStatus: "Exchange status",
  liveBoard: "LIVE BOARD",
  detectedOpportunities: "Detected opportunities",
  pair: "Pair",
  allPairs: "All pairs",
  buy: "Buy",
  sell: "Sell",
  grossSpread: "Gross spread",
  netGain: "Net gain",
  on100: "On 100 USD",
  captures: "Captures",
  cumulativeGain: "Cumulative gain",
  duration: "Duration",
  freshness: "Freshness",
  status: "Status",
  monitoring: "Monitoring in progress",
  noGap: "No net gap at or above 0.50% for this filter.",
  top20Note: "Top 20 opportunities shown out of {count} eligible.",
  active: "Active",
  weakening: "Weakening",
  hourlyAnalysis: "HOURLY ANALYSIS",
  currentWindow: "Current-window overview",
  continuousUpdate: "Continuous update · closes every hour",
  byPair: "Distribution by pair",
  opportunities: "opportunities",
  averageSuffix: "average",
  cumulativeSuffix: "cumulative",
  gainLevel: "Gain level",
  averageNetGain: "average net gain",
  fixed100: "fixed 100 USD base",
  buyExchanges: "Buy exchanges",
  simulatedCaptures: "simulated captures",
  buyDirection: "buy direction",
  sellExchanges: "Sell exchanges",
  sellDirection: "sell direction",
  gapLifetime: "Gap lifetime",
  uniqueCycles: "unique cycles",
  closedThisHour: "closed this hour",
  dataFreshness: "Data freshness",
  comparableQuotes: "comparable quotes",
  today: "Today",
  uniqueOpportunities: "{count} unique opportunities",
  theoreticalCumulative: "Theoretical cumulative gain",
  theoreticalBalance: "Theoretical balance",
  reportOf: "Report for {date}",
  opportunitiesCsv: "Opportunities CSV",
  hourlyCsv: "Hourly summary CSV",
  dailyReport: "Daily report",
  waitingData: "Waiting for data",
  indicativeData: "Indicative data.",
  disclaimer: "Capital assumed to be pre-positioned. Coinbase USD normalized to USDT. Projection excludes depth, slippage and execution risk.",
  feeDisclosure: "Conservative taker fees · Schedule checked August 20, 2026",
  language: "Language",
  other: "Other",
  gain_050_060: "0.50–0.60%",
  gain_060_080: "0.60–0.80%",
  gain_080_100: "0.80–1.00%",
  gain_gt_100: "> 1.00%",
  duration_lt_1s: "< 1 s",
  duration_1_3s: "1–3 s",
  duration_3_10s: "3–10 s",
  duration_10_30s: "10–30 s",
  duration_gt_30s: "> 30 s",
  fresh_lt_100: "< 100 ms",
  fresh_100_250: "100–250 ms",
  fresh_250_500: "250–500 ms",
  fresh_500_1000: "500–1,000 ms",
  fresh_gt_1000: "> 1,000 ms",
} as const;

type TranslationKey = keyof typeof en;
type Dictionary = Record<TranslationKey, string>;

const es: Dictionary = {
  home: "Inicio de PulseEdge", streamLive: "FLUJO EN VIVO", connecting: "CONECTANDO…", offline: "SIN CONEXIÓN",
  heroKicker: "MONITOR DE OPORTUNIDADES CEX · V1", heroLine1: "Ventajas del mercado,", heroLine2: "cuando ocurren.",
  lede: "Diferencias bid/ask netas de comisiones, supervisadas continuamente en seis exchanges. Solo monitorización — sin ejecución automática.",
  demoMode: "MODO DEMO", liveData: "DATOS EN VIVO", entryThreshold: "Umbral de entrada", exitThreshold: "Salida por debajo de 0,40 % tras 750 ms",
  monitoringSummary: "Resumen de monitorización", activeOpportunities: "Oportunidades activas", shownTop20: "{count} mostradas en el top 20",
  bestNetGain: "Mejor ganancia neta", waiting: "en espera", hourlyCaptures: "Capturas por hora", averageNet: "{value} neto medio",
  calculating: "calculando", cumulativeToday: "Ganancia acumulada hoy", fixedBase: "base fija de 100 USD", exchangeStatus: "Estado de exchanges",
  liveBoard: "TABLERO EN VIVO", detectedOpportunities: "Oportunidades detectadas", pair: "Par", allPairs: "Todos los pares", buy: "Comprar", sell: "Vender",
  grossSpread: "Spread bruto", netGain: "Ganancia neta", on100: "Sobre 100 USD", captures: "Capturas", cumulativeGain: "Ganancia acumulada",
  duration: "Duración", freshness: "Actualidad", status: "Estado", monitoring: "Monitorización en curso", noGap: "No hay diferencias netas iguales o superiores al 0,50 % para este filtro.",
  top20Note: "Se muestran las 20 mejores de {count} oportunidades elegibles.", active: "Activa", weakening: "Debilitándose",
  hourlyAnalysis: "ANÁLISIS POR HORA", currentWindow: "Resumen de la ventana actual", continuousUpdate: "Actualización continua · cierre cada hora",
  byPair: "Distribución por par", opportunities: "oportunidades", averageSuffix: "de media", cumulativeSuffix: "acumulados", gainLevel: "Nivel de ganancia",
  averageNetGain: "ganancia neta media", fixed100: "base fija de 100 USD", buyExchanges: "Exchanges de compra", simulatedCaptures: "capturas simuladas",
  buyDirection: "dirección de compra", sellExchanges: "Exchanges de venta", sellDirection: "dirección de venta", gapLifetime: "Duración del gap",
  uniqueCycles: "ciclos únicos", closedThisHour: "cerrados esta hora", dataFreshness: "Actualidad de datos", comparableQuotes: "cotizaciones comparables",
  today: "Hoy", uniqueOpportunities: "{count} oportunidades únicas", theoreticalCumulative: "Ganancia acumulada teórica", theoreticalBalance: "Saldo teórico",
  reportOf: "Informe del {date}", opportunitiesCsv: "Oportunidades CSV", hourlyCsv: "Resumen horario CSV", dailyReport: "Informe diario", waitingData: "Esperando datos",
  indicativeData: "Datos indicativos.", disclaimer: "Capital supuestamente preposicionado. Coinbase USD normalizado a USDT. Proyección sin profundidad, slippage ni riesgo de ejecución.",
  feeDisclosure: "Comisiones taker conservadoras · Tarifas verificadas el 20 de agosto de 2026", language: "Idioma", other: "Otros",
  gain_050_060: "0,50–0,60 %", gain_060_080: "0,60–0,80 %", gain_080_100: "0,80–1,00 %", gain_gt_100: "> 1,00 %",
  duration_lt_1s: "< 1 s", duration_1_3s: "1–3 s", duration_3_10s: "3–10 s", duration_10_30s: "10–30 s", duration_gt_30s: "> 30 s",
  fresh_lt_100: "< 100 ms", fresh_100_250: "100–250 ms", fresh_250_500: "250–500 ms", fresh_500_1000: "500–1.000 ms", fresh_gt_1000: "> 1.000 ms",
};

const fr: Dictionary = {
  home: "Accueil PulseEdge", streamLive: "STREAM LIVE", connecting: "CONNEXION…", offline: "HORS LIGNE",
  heroKicker: "CEX OPPORTUNITY MONITOR · V1", heroLine1: "Market edges,", heroLine2: "as they happen.",
  lede: "Écarts bid/ask nets de frais, surveillés en continu sur six exchanges. Monitoring uniquement — aucune exécution automatique.",
  demoMode: "MODE DÉMO", liveData: "DONNÉES LIVE", entryThreshold: "Seuil d’entrée", exitThreshold: "Sortie sous 0,40 % après 750 ms",
  monitoringSummary: "Résumé du monitoring", activeOpportunities: "Opportunités actives", shownTop20: "{count} affichées dans le top 20",
  bestNetGain: "Meilleur gain net", waiting: "en attente", hourlyCaptures: "Exploitations sur l’heure", averageNet: "{value} net moyen",
  calculating: "calcul en cours", cumulativeToday: "Gain cumulé aujourd’hui", fixedBase: "base fixe de 100 USD", exchangeStatus: "État des exchanges",
  liveBoard: "LIVE BOARD", detectedOpportunities: "Opportunités détectées", pair: "Paire", allPairs: "Toutes les paires", buy: "Acheter", sell: "Vendre",
  grossSpread: "Spread brut", netGain: "Gain net", on100: "Sur 100 USD", captures: "Exploitations", cumulativeGain: "Gain cumulé",
  duration: "Durée", freshness: "Fraîcheur", status: "État", monitoring: "Surveillance en cours", noGap: "Aucun écart net supérieur ou égal à 0,50 % pour ce filtre.",
  top20Note: "20 meilleures opportunités affichées sur {count} éligibles.", active: "Active", weakening: "Faiblit",
  hourlyAnalysis: "ANALYSE HORAIRE", currentWindow: "Lecture de la fenêtre en cours", continuousUpdate: "Mise à jour continue · clôture chaque heure",
  byPair: "Répartition par paire", opportunities: "opportunités", averageSuffix: "moyen", cumulativeSuffix: "cumulés", gainLevel: "Niveau de gain",
  averageNetGain: "gain net moyen", fixed100: "base fixe 100 USD", buyExchanges: "Exchanges à l’achat", simulatedCaptures: "exploitations simulées",
  buyDirection: "direction achat", sellExchanges: "Exchanges à la vente", sellDirection: "direction vente", gapLifetime: "Durée de vie des gaps",
  uniqueCycles: "cycles uniques", closedThisHour: "clôturés sur l’heure", dataFreshness: "Fraîcheur des données", comparableQuotes: "quotes comparables",
  today: "Aujourd’hui", uniqueOpportunities: "{count} opportunités uniques", theoreticalCumulative: "Gain cumulé théorique", theoreticalBalance: "Solde théorique",
  reportOf: "Rapport du {date}", opportunitiesCsv: "Opportunités CSV", hourlyCsv: "Synthèse horaire CSV", dailyReport: "Compte rendu", waitingData: "En attente de données",
  indicativeData: "Données indicatives.", disclaimer: "Capital supposé pré-positionné. Coinbase USD normalisé vers USDT. Projection hors profondeur, slippage et risque d’exécution.",
  feeDisclosure: "Frais taker conservateurs · Barème vérifié le 20 août 2026", language: "Langue", other: "Autres",
  gain_050_060: "0,50–0,60 %", gain_060_080: "0,60–0,80 %", gain_080_100: "0,80–1,00 %", gain_gt_100: "> 1,00 %",
  duration_lt_1s: "< 1 s", duration_1_3s: "1–3 s", duration_3_10s: "3–10 s", duration_10_30s: "10–30 s", duration_gt_30s: "> 30 s",
  fresh_lt_100: "< 100 ms", fresh_100_250: "100–250 ms", fresh_250_500: "250–500 ms", fresh_500_1000: "500–1 000 ms", fresh_gt_1000: "> 1 000 ms",
};

const de: Dictionary = {
  home: "PulseEdge Startseite", streamLive: "STREAM LIVE", connecting: "VERBINDUNG…", offline: "OFFLINE",
  heroKicker: "CEX-CHANCENMONITOR · V1", heroLine1: "Marktvorteile,", heroLine2: "wenn sie entstehen.",
  lede: "Gebührenbereinigte Bid/Ask-Abstände werden fortlaufend auf sechs Börsen überwacht. Nur Monitoring — keine automatische Ausführung.",
  demoMode: "DEMO-MODUS", liveData: "LIVE-DATEN", entryThreshold: "Einstiegsschwelle", exitThreshold: "Ausstieg unter 0,40 % nach 750 ms",
  monitoringSummary: "Monitoring-Übersicht", activeOpportunities: "Aktive Chancen", shownTop20: "{count} in den Top 20 angezeigt",
  bestNetGain: "Bester Nettogewinn", waiting: "wartet", hourlyCaptures: "Nutzungen pro Stunde", averageNet: "{value} durchschnittlich netto",
  calculating: "wird berechnet", cumulativeToday: "Kumulierter Gewinn heute", fixedBase: "feste Basis von 100 USD", exchangeStatus: "Börsenstatus",
  liveBoard: "LIVE-BOARD", detectedOpportunities: "Erkannte Chancen", pair: "Paar", allPairs: "Alle Paare", buy: "Kaufen", sell: "Verkaufen",
  grossSpread: "Brutto-Spread", netGain: "Nettogewinn", on100: "Auf 100 USD", captures: "Nutzungen", cumulativeGain: "Kumulierter Gewinn",
  duration: "Dauer", freshness: "Aktualität", status: "Status", monitoring: "Überwachung läuft", noGap: "Keine Nettodifferenz von mindestens 0,50 % für diesen Filter.",
  top20Note: "Top 20 von {count} geeigneten Chancen werden angezeigt.", active: "Aktiv", weakening: "Schwächer",
  hourlyAnalysis: "STÜNDLICHE ANALYSE", currentWindow: "Übersicht des aktuellen Fensters", continuousUpdate: "Fortlaufende Aktualisierung · stündlicher Abschluss",
  byPair: "Verteilung nach Paar", opportunities: "Chancen", averageSuffix: "im Mittel", cumulativeSuffix: "kumuliert", gainLevel: "Gewinnniveau",
  averageNetGain: "durchschnittlicher Nettogewinn", fixed100: "feste Basis 100 USD", buyExchanges: "Kaufbörsen", simulatedCaptures: "simulierte Nutzungen",
  buyDirection: "Kaufrichtung", sellExchanges: "Verkaufsbörsen", sellDirection: "Verkaufsrichtung", gapLifetime: "Lebensdauer der Lücke",
  uniqueCycles: "eindeutige Zyklen", closedThisHour: "in dieser Stunde geschlossen", dataFreshness: "Datenaktualität", comparableQuotes: "vergleichbare Kurse",
  today: "Heute", uniqueOpportunities: "{count} eindeutige Chancen", theoreticalCumulative: "Theoretischer kumulierter Gewinn", theoreticalBalance: "Theoretischer Saldo",
  reportOf: "Bericht vom {date}", opportunitiesCsv: "Chancen CSV", hourlyCsv: "Stundenübersicht CSV", dailyReport: "Tagesbericht", waitingData: "Warten auf Daten",
  indicativeData: "Indikative Daten.", disclaimer: "Kapital gilt als vorpositioniert. Coinbase USD wird auf USDT normalisiert. Projektion ohne Tiefe, Slippage und Ausführungsrisiko.",
  feeDisclosure: "Konservative Taker-Gebühren · Tarif geprüft am 20. August 2026", language: "Sprache", other: "Andere",
  gain_050_060: "0,50–0,60 %", gain_060_080: "0,60–0,80 %", gain_080_100: "0,80–1,00 %", gain_gt_100: "> 1,00 %",
  duration_lt_1s: "< 1 s", duration_1_3s: "1–3 s", duration_3_10s: "3–10 s", duration_10_30s: "10–30 s", duration_gt_30s: "> 30 s",
  fresh_lt_100: "< 100 ms", fresh_100_250: "100–250 ms", fresh_250_500: "250–500 ms", fresh_500_1000: "500–1.000 ms", fresh_gt_1000: "> 1.000 ms",
};

const DICTIONARIES: Record<Language, Dictionary> = { en, es, fr, de };
export const LOCALES: Record<Language, string> = { en: "en-US", es: "es-ES", fr: "fr-FR", de: "de-DE" };

export function useI18n() {
  const [language, setLanguageState] = useState<Language>("en");

  useEffect(() => {
    const saved = window.localStorage.getItem("pulseedge-language");
    const browser = navigator.language.slice(0, 2);
    const detected = LANGUAGES.includes(saved as Language)
      ? saved as Language
      : LANGUAGES.includes(browser as Language) ? browser as Language : "en";
    setLanguageState(detected);
    document.documentElement.lang = detected;
  }, []);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    window.localStorage.setItem("pulseedge-language", next);
    document.documentElement.lang = next;
  }, []);

  const t = useCallback((key: TranslationKey, values?: Record<string, string | number>) => {
    let text: string = DICTIONARIES[language][key];
    for (const [name, value] of Object.entries(values ?? {})) text = text.replaceAll(`{${name}}`, String(value));
    return text;
  }, [language]);

  return { language, locale: LOCALES[language], setLanguage, t };
}

export type Translator = ReturnType<typeof useI18n>["t"];
