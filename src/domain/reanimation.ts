import { nameKey } from './katalogLogik';
import { stichwortText } from './stichwort';
import { bereichVon, type Einsatz, type KatalogEintrag, type Typ } from './types';

/*
 * Reanimations-Stichworte (N-Reanimation, N-Telefonreanimation): Das nächstgelegene HLF fährt mit.
 * Der Einsatz zählt trotzdem einmal, und zwar im Bereich des alarmierten Stichworts (Rettungsdienst).
 */

type Katalog = ReadonlyMap<number, KatalogEintrag>;

const REANIMATION = /reanimation|kreislaufstillstand/;

export const istReanimation = (name: string | undefined): boolean => !!name && REANIMATION.test(nameKey(name));

/** Bei diesen Stichworten fährt das HLF nach der örtlichen Regel mit; das gilt nur in den eigenen Diensten, nicht in Zusatzdiensten. */
export const hlfNachRegel = (typ: Typ, kategorie: string | undefined, eigenerDienst: boolean): boolean => typ === 'N' && eigenerDienst && istReanimation(kategorie);

const istFwFahrzeug = (k: KatalogEintrag | undefined): boolean => !!k && (k.bereich === 'FW' || /\bhlf\b/.test(nameKey(k.name)));

/** Name des Feuerwehrfahrzeugs, wenn du bei einem Rettungsdienst-Stichwort dort gesessen hast (z. B. „HLF“), sonst null. */
export function fwBesatzung(e: Pick<Einsatz, 'typ' | 'fahrzeugId'>, katalog: Katalog): string | null {
  if (bereichVon(e.typ) !== 'RD' || e.fahrzeugId == null) return null;
  const k = katalog.get(e.fahrzeugId);
  return istFwFahrzeug(k) ? k!.name : null;
}

export interface ReanimationStatistik {
  gesamt: number;
  /** Je Stichwort, häufigste zuerst. */
  stichworte: { name: string; n: number }[];
  /** Je eigenem Fahrzeug, häufigste zuerst. */
  fahrzeuge: { name: string; n: number }[];
  mitHlf: number;
  /** Kreislaufstillstand vor Ort: Diagnose Reanimation oder NACA VI bzw. VII. */
  bestaetigt: number;
  /** Einsätze mit Befund (Diagnose, NACA oder Fehleinsatz). */
  beurteilt: number;
}

export function berechneReanimationen(einsaetze: readonly Einsatz[], katalog: Katalog): ReanimationStatistik {
  const stichworte = new Map<string, number>();
  const fahrzeuge = new Map<string, number>();
  const plus = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  const liste = (m: Map<string, number>) => [...m].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de'));
  let gesamt = 0;
  let mitHlf = 0;
  let bestaetigt = 0;
  let beurteilt = 0;
  einsaetze.forEach((e) => {
    const kategorie = katalog.get(e.kategorieId)?.name;
    if (bereichVon(e.typ) !== 'RD' || !istReanimation(kategorie)) return;
    gesamt += 1;
    plus(stichworte, stichwortText(e.typ, kategorie!));
    plus(fahrzeuge, (e.fahrzeugId != null && katalog.get(e.fahrzeugId)?.name) || 'Ohne Angabe');
    if (e.hlfAlarmiert) mitHlf += 1;
    if (e.diagnoseId == null && e.naca == null && e.ausgang !== 'fehleinsatz') return;
    beurteilt += 1;
    if ((e.naca ?? 0) >= 6 || istReanimation(e.diagnoseId != null ? katalog.get(e.diagnoseId)?.name : undefined)) bestaetigt += 1;
  });
  return { gesamt, stichworte: liste(stichworte), fahrzeuge: liste(fahrzeuge), mitHlf, bestaetigt, beurteilt };
}
