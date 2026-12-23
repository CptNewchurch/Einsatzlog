import { parseUhrzeit, uhrzeitImFenster } from './time';
import type { Dienst, Einsatz, Funktionswechsel } from './types';

/** Fahrzeug und Rolle, die zu einem Zeitpunkt galten. */
export interface Funktion {
  fahrzeugId?: number;
  rolleId?: number;
}

export interface FunktionsAbschnitt extends Funktion {
  von: number;
  bis: number;
}

type DienstMitFunktion = Pick<Dienst, 'beginn' | 'ende' | 'fahrzeugId' | 'rolleId' | 'funktionswechsel'>;

const sortiert = (w: readonly Funktionswechsel[] | undefined) => [...(w ?? [])].sort((a, b) => a.ab - b.ab);

/** Der Dienst in Abschnitten gleicher Funktion, in zeitlicher Reihenfolge; ohne Wechsel genau einer. */
export function funktionsAbschnitte(d: DienstMitFunktion): FunktionsAbschnitt[] {
  const liste: FunktionsAbschnitt[] = [{ von: d.beginn, bis: d.ende, fahrzeugId: d.fahrzeugId, rolleId: d.rolleId }];
  // Ein Wechsel außerhalb des Dienstes (z. B. nach verkürzter Dienstzeit aus einer Sicherung) bleibt unberücksichtigt.
  sortiert(d.funktionswechsel)
    .filter((w) => w.ab > d.beginn && w.ab < d.ende)
    .forEach((w) => {
      liste[liste.length - 1].bis = w.ab;
      liste.push({ von: w.ab, bis: d.ende, fahrzeugId: w.fahrzeugId, rolleId: w.rolleId });
    });
  return liste;
}

/** Die Funktion zum Zeitpunkt der Alarmierung; ab der Minute des Wechsels gilt die neue. Ohne Zeitpunkt die zu Dienstbeginn. */
export function funktionZu(d: DienstMitFunktion, ms: number | null): Funktion {
  let f: Funktion = { fahrzeugId: d.fahrzeugId, rolleId: d.rolleId };
  if (ms != null) {
    funktionsAbschnitte(d).forEach((a) => {
      if (a.von <= ms) f = { fahrzeugId: a.fahrzeugId, rolleId: a.rolleId };
    });
  }
  return f;
}

/**
 * Überträgt eine neue Funktion auf die Angaben eines Einsatzes. Ersetzt wird nur, was bisher der alten Funktion
 * entsprach; abweichend Eingetragenes bleibt stehen.
 */
export function uebernimmFunktion(jetzt: Funktion, alt: Funktion, neu: Funktion): Funktion {
  return {
    fahrzeugId: jetzt.fahrzeugId === alt.fahrzeugId ? neu.fahrzeugId : jetzt.fahrzeugId,
    rolleId: jetzt.rolleId === alt.rolleId ? neu.rolleId : jetzt.rolleId,
  };
}

/** Die Einsätze, deren Fahrzeug oder Rolle durch geänderte Funktionswechsel nicht mehr passt, bereits angepasst. */
export function angepassteEinsaetze(alt: DienstMitFunktion, neu: DienstMitFunktion, einsaetze: readonly Einsatz[]): Einsatz[] {
  if (!alt.funktionswechsel?.length && !neu.funktionswechsel?.length) return [];
  return einsaetze.flatMap((e) => {
    const f = uebernimmFunktion(e, funktionZu(alt, e.alarm), funktionZu(neu, e.alarm));
    if (f.fahrzeugId === e.fahrzeugId && f.rolleId === e.rolleId) return [];
    const { fahrzeugId: _f, rolleId: _r, ...rest } = e;
    return [{ ...rest, ...(f.fahrzeugId != null ? { fahrzeugId: f.fahrzeugId } : {}), ...(f.rolleId != null ? { rolleId: f.rolleId } : {}) }];
  });
}

/** Ein Wechsel, wie er im Formular steht. */
export interface WechselEingabe extends Funktion {
  ab: string;
}

export interface WechselErgebnis {
  /** Zeitpunkt des Wechsels, sobald er gültig ist. */
  ab: number | null;
  zeitFehler?: string;
  funktionFehler?: string;
}

/** Prüft die Wechsel gegen die Dienstzeit; die Ergebnisse stehen in der Reihenfolge der Eingabe. */
export function pruefeWechsel(
  eingaben: readonly WechselEingabe[],
  dienst: Pick<Dienst, 'beginn' | 'ende'> & Funktion,
): WechselErgebnis[] {
  const ergebnisse = eingaben.map((w): WechselErgebnis => {
    const p = parseUhrzeit(w.ab);
    if (!w.ab) return { ab: null, zeitFehler: 'Uhrzeit des Wechsels angeben.' };
    if (!p) return { ab: null, zeitFehler: 'Uhrzeit wie 19:30 eingeben.' };
    const ab = uhrzeitImFenster(p.h, p.m, dienst.beginn, dienst.ende);
    if (ab == null || ab <= dienst.beginn || ab >= dienst.ende) return { ab: null, zeitFehler: 'Der Wechsel muss zwischen Dienstbeginn und Dienstende liegen.' };
    return { ab };
  });
  let vorher: Funktion = dienst;
  let vorherAb: number | null = null;
  eingaben
    .map((w, i) => ({ w, r: ergebnisse[i] }))
    .filter((x) => x.r.ab != null)
    .sort((a, b) => a.r.ab! - b.r.ab!)
    .forEach(({ w, r }) => {
      if (r.ab === vorherAb) r.zeitFehler = 'Zu dieser Uhrzeit gibt es schon einen Wechsel.';
      if (w.fahrzeugId == null && w.rolleId == null) r.funktionFehler = 'Wähle Fahrzeug oder Rolle.';
      else if (w.fahrzeugId === vorher.fahrzeugId && w.rolleId === vorher.rolleId) r.funktionFehler = 'Fahrzeug und Rolle sind wie zuvor. Ändere mindestens eines davon.';
      vorher = w;
      vorherAb = r.ab;
    });
  return ergebnisse;
}
