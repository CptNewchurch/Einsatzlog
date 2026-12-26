import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { erzeugeBackup, pruefeBackup, stelleWiederHer } from '../src/db/backup';
import { db } from '../src/db/db';
import { sorgeFuerStartlisten } from '../src/db/seed';
import { berechneReanimationen, fwBesatzung, hlfNachRegel } from '../src/domain/reanimation';
import { berechneStatistik } from '../src/domain/stats';
import type { Dienst, Einsatz, KatalogEintrag } from '../src/domain/types';

const eintraege: KatalogEintrag[] = [
  { id: 1, typ: 'kategorie', name: 'Reanimation', aktiv: true, typen: ['N'] },
  { id: 2, typ: 'kategorie', name: 'Telefonreanimation', aktiv: true, typen: ['N'] },
  { id: 3, typ: 'kategorie', name: 'Internistisch', aktiv: true, typen: ['R', 'N'] },
  { id: 10, typ: 'fahrzeug', name: 'RTW', aktiv: true, bereich: 'RD' },
  { id: 11, typ: 'fahrzeug', name: 'HLF', aktiv: true, bereich: 'FW' },
  { id: 20, typ: 'diagnose', name: 'Reanimation', aktiv: true },
  { id: 21, typ: 'diagnose', name: 'Synkope / Kollaps', aktiv: true },
];
const katalog = new Map(eintraege.map((k) => [k.id!, k]));
const e = (kategorieId: number, rest: Partial<Einsatz> = {}): Einsatz => ({ dienstId: 1, typ: 'N', alarm: 10, status1: 20, kategorieId, ...rest });

describe('Reanimation mit HLF', () => {
  it('schlägt das HLF nur bei N-Reanimation und N-Telefonreanimation im eigenen Dienst vor', () => {
    expect(hlfNachRegel('N', 'Reanimation', true)).toBe(true);
    expect(hlfNachRegel('N', 'Telefonreanimation', true)).toBe(true);
    expect(hlfNachRegel('N', 'Internistisch', true)).toBe(false);
    expect(hlfNachRegel('R', 'Reanimation', true)).toBe(false);
    expect(hlfNachRegel('N', 'Reanimation', false)).toBe(false);
  });
  it('erkennt die HLF-Besatzung nur bei Rettungsdienst-Stichworten', () => {
    expect(fwBesatzung(e(1, { fahrzeugId: 11 }), katalog)).toBe('HLF');
    expect(fwBesatzung(e(1, { fahrzeugId: 10 }), katalog)).toBeNull();
    expect(fwBesatzung(e(1, { fahrzeugId: 11, typ: 'H' }), katalog)).toBeNull();
  });
  it('wertet Stichworte, Fahrzeuge, HLF und Bestätigung aus', () => {
    const r = berechneReanimationen(
      [
        e(1, { fahrzeugId: 10, hlfAlarmiert: true, diagnoseId: 20 }),
        e(1, { fahrzeugId: 11, hlfAlarmiert: true, naca: 7 }),
        e(2, { fahrzeugId: 10, hlfAlarmiert: false, diagnoseId: 21, naca: 3 }),
        e(2, { ausgang: 'fehleinsatz' }),
        e(1),
        e(3, { diagnoseId: 20 }),
      ],
      katalog,
    );
    expect(r).toEqual({
      gesamt: 5, mitHlf: 2, bestaetigt: 2, beurteilt: 4,
      stichworte: [{ name: 'N-Reanimation', n: 3 }, { name: 'N-Telefonreanimation', n: 2 }],
      fahrzeuge: [{ name: 'Ohne Angabe', n: 2 }, { name: 'RTW', n: 2 }, { name: 'HLF', n: 1 }],
    });
  });
  it('zählt einmal, im Rettungsdienst, auch auf dem HLF', () => {
    const d = { id: 1, sollBeginn: 1, sollEnde: 100, beginn: 1, ende: 100 } as Dienst;
    const s = berechneStatistik([d], [e(1, { fahrzeugId: 11, hlfAlarmiert: true, kraefteRtw: 1, kraefteNef: 1 })], { jahr: null, bereich: 'alle', dienstart: 'alle' }, true, []);
    expect(s).toMatchObject({ anzahl: 1, rd: 1, fw: 0, kraefte: [{ text: 'R1N1 + HLF', n: 1 }] });
  });
});

describe('Umstellung von 1.10.0', () => {
  beforeEach(async () => {
    await Promise.all([db.dienste.clear(), db.einsaetze.clear(), db.uebungen.clear(), db.katalog.clear(), db.meta.clear()]);
    await db.katalog.bulkAdd([
      { id: 1, typ: 'kategorie', name: 'reanimation', aktiv: true, typen: ['R'] },
      { id: 3, typ: 'kategorie', name: 'Internistisch', aktiv: true, typen: ['R', 'N'] },
    ]);
    await db.meta.put({ key: 'seedVersion', value: 6 });
    const zeit = { sollBeginn: 1, sollEnde: 100, beginn: 1, ende: 100 };
    await db.dienste.bulkAdd([{ id: 1, ...zeit }, { id: 2, ...zeit, zusatzdienst: true }] as Dienst[]);
    await db.einsaetze.bulkAdd([e(1, { id: 1 }), e(1, { id: 2, dienstId: 2 }), e(3, { id: 3 }), e(1, { id: 4, hlfAlarmiert: false })]);
  });
  const pruefe = async () => {
    expect((await db.einsaetze.orderBy('id').toArray()).map((x) => x.hlfAlarmiert)).toEqual([true, undefined, undefined, false]);
    const rea = (await db.katalog.toArray()).filter((k) => /reanimation/i.test(k.name));
    expect(rea.map((k) => [k.name, k.typen])).toEqual([['reanimation', ['R', 'N']], ['Telefonreanimation', ['N']]]);
  };
  it('trägt das HLF bei eigenen N-Reanimationen nach und legt keine Dubletten an', async () => {
    await sorgeFuerStartlisten();
    await pruefe();
  });
  it('gilt auch für eingespielte Sicherungen', async () => {
    await stelleWiederHer(pruefeBackup(JSON.parse(JSON.stringify(await erzeugeBackup()))));
    await pruefe();
  });
});
