import { describe, expect, it } from 'vitest';
import { angepassteEinsaetze, funktionsAbschnitte, funktionZu, pruefeWechsel, uebernimmFunktion } from '../src/domain/funktion';
import { nutzung } from '../src/domain/katalogLogik';
import { zeitpunkt } from '../src/domain/time';
import type { Dienst, Einsatz } from '../src/domain/types';

const T = (tag: number, h: number, m = 0) => zeitpunkt(`2026-12-${tag}`, h, m);
// 1/2 = RTW/Fahrer, 3/4 = HLF/Angriffstrupp
const ohne: Dienst = { id: 1, sollBeginn: T(14, 7, 30), sollEnde: T(15, 7, 30), beginn: T(14, 7, 30), ende: T(15, 7, 30), fahrzeugId: 1, rolleId: 2 };
const mit: Dienst = { ...ohne, funktionswechsel: [{ ab: T(15, 1), fahrzeugId: 1, rolleId: 4 }, { ab: T(14, 19, 30), fahrzeugId: 3, rolleId: 4 }] };
const einsatz = (id: number, alarm: number, rest: Partial<Einsatz> = {}): Einsatz => ({ id, dienstId: 1, typ: 'R', kategorieId: 9, alarm, status1: alarm + 1_800_000, fahrzeugId: 1, rolleId: 2, ...rest });

describe('Funktionswechsel', () => {
  it('teilt den Dienst lückenlos und zeitlich sortiert auf, auch über Mitternacht', () => {
    expect(funktionsAbschnitte(mit)).toEqual([
      { von: T(14, 7, 30), bis: T(14, 19, 30), fahrzeugId: 1, rolleId: 2 },
      { von: T(14, 19, 30), bis: T(15, 1), fahrzeugId: 3, rolleId: 4 },
      { von: T(15, 1), bis: T(15, 7, 30), fahrzeugId: 1, rolleId: 4 },
    ]);
    expect(funktionsAbschnitte(ohne)).toHaveLength(1);
  });

  it('ab der Minute des Wechsels gilt die neue Funktion', () => {
    expect(funktionZu(mit, T(14, 19, 29)).fahrzeugId).toBe(1);
    expect(funktionZu(mit, T(14, 19, 30)).fahrzeugId).toBe(3);
    expect(funktionZu(mit, null)).toEqual({ fahrzeugId: 1, rolleId: 2 });
    expect(funktionZu(mit, T(15, 8))).toEqual({ fahrzeugId: 1, rolleId: 4 });
  });

  it('übernimmt nur, was nicht selbst geändert wurde', () => {
    expect(uebernimmFunktion({ fahrzeugId: 1, rolleId: 7 }, { fahrzeugId: 1, rolleId: 2 }, { fahrzeugId: 3, rolleId: 4 })).toEqual({ fahrzeugId: 3, rolleId: 7 });
  });

  it('passt erfasste Einsätze nach dem Wechsel an und lässt abweichende stehen', () => {
    const liste = [einsatz(1, T(14, 10)), einsatz(2, T(14, 20)), einsatz(3, T(14, 21), { fahrzeugId: 5, rolleId: 6 })];
    const neu = angepassteEinsaetze(ohne, mit, liste);
    expect(neu).toEqual([{ ...liste[1], fahrzeugId: 3, rolleId: 4 }]);
    // Wird der Wechsel wieder entfernt, kehrt der Einsatz zur Funktion vom Dienstbeginn zurück.
    expect(angepassteEinsaetze(mit, ohne, neu)).toEqual([liste[1]]);
  });

  it('ohne Funktionswechsel ändert ein anderes Fahrzeug im Dienst keine Einsätze', () => {
    expect(angepassteEinsaetze(ohne, { ...ohne, fahrzeugId: 3 }, [einsatz(1, T(14, 10))])).toEqual([]);
  });

  it('prüft Uhrzeit, Doppelungen und ob sich etwas ändert', () => {
    const f = (ab: string, fahrzeugId?: number, rolleId?: number) => ({ ab, fahrzeugId, rolleId });
    expect(pruefeWechsel([f('19:30', 3, 4), f('01:00', 1, 2)], ohne)).toEqual([{ ab: T(14, 19, 30) }, { ab: T(15, 1) }]);
    expect(pruefeWechsel([f('', 3, 4)], ohne)[0].zeitFehler).toMatch(/angeben/);
    expect(pruefeWechsel([f('07:30', 3, 4)], ohne)[0].zeitFehler).toMatch(/zwischen/);
    expect(pruefeWechsel([f('19:30', 1, 2)], ohne)[0].funktionFehler).toMatch(/wie zuvor/);
    expect(pruefeWechsel([f('19:30')], ohne)[0].funktionFehler).toMatch(/Wähle/);
    expect(pruefeWechsel([f('19:30', 3, 4), f('19:30', 1, 2)], ohne)[1].zeitFehler).toMatch(/schon einen Wechsel/);
    expect(pruefeWechsel([f('20:00', 3, 4)], { ...ohne, ende: T(14, 19, 30) })[0].zeitFehler).toMatch(/zwischen/);
  });

  it('Fahrzeug und Rolle aus einem Wechsel gelten in den Listen als verwendet, je Dienst einmal', () => {
    expect(nutzung('fahrzeug', [mit], [])).toEqual(new Map([[1, 1], [3, 1]]));
    expect(nutzung('rolle', [mit], [])).toEqual(new Map([[2, 1], [4, 1]]));
  });
});
