import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/db';
import { erzeugeBackup, pruefeBackup, stelleWiederHer } from '../src/db/backup';
import { DIAGNOSEN, MELDEBILDER, SEED_VERSION, sorgeFuerStartlisten } from '../src/db/seed';
import { abweichungZuPruefen, fachVon, pruefSchluessel, vergleicheFach, vermuteFach } from '../src/domain/fachgruppe';
import { berechneTriage } from '../src/domain/triageStats';
import type { Dienst, Einsatz, KatalogEintrag } from '../src/domain/types';

const eintraege: KatalogEintrag[] = [
  { id: 1, typ: 'kategorie', name: 'VU', aktiv: true, typen: ['H', 'ABC', 'R'] },
  { id: 2, typ: 'kategorie', name: 'Internistisch', aktiv: true, typen: ['R', 'N'] },
  { id: 3, typ: 'kategorie', name: 'Chirurgisch', aktiv: true, typen: ['R', 'N'] },
  { id: 10, typ: 'meldebild', name: 'Fahrradsturz', aktiv: true },
  { id: 11, typ: 'meldebild', name: 'Akutes Koronarsyndrom (AKS)', aktiv: true },
  { id: 12, typ: 'meldebild', name: 'Sturz', aktiv: true },
  { id: 13, typ: 'meldebild', name: 'Irgendwas', aktiv: true },
  { id: 20, typ: 'diagnose', name: 'Kopfplatzwunde', aktiv: true },
  { id: 21, typ: 'diagnose', name: 'Krampfanfall', aktiv: true },
  { id: 22, typ: 'diagnose', name: 'Rückenschmerzen', aktiv: true },
  { id: 23, typ: 'diagnose', name: 'Synkope / Kollaps', aktiv: true },
  { id: 24, typ: 'diagnose', name: 'Rätselhaft', aktiv: true },
  { id: 25, typ: 'diagnose', name: 'irgendwas', aktiv: true },
];
const katalog = new Map(eintraege.map((k) => [k.id!, k]));
const e = (kategorieId: number, leitstelleDiagnoseId: number | undefined, diagnoseId: number | undefined, rest: Partial<Einsatz> = {}): Einsatz => ({
  dienstId: 1, typ: 'R', alarm: 1, status1: 2, kategorieId, leitstelleDiagnoseId, diagnoseId, ...rest,
});
const status = (x: Einsatz, k = katalog) => vergleicheFach(x, k)?.status ?? null;

describe('Fachlicher Abgleich', () => {
  it('R-VU, Fahrradsturz und Kopfplatzwunde passen zusammen', () => {
    expect(status(e(1, 10, 20))).toBe('passt');
    expect(status(e(1, undefined, 20))).toBe('passt');
  });
  it('Fahrradsturz mit Krampfanfall und AKS mit Rückenschmerzen weichen ab', () => {
    expect(status(e(1, 10, 21))).toBe('abweichung');
    expect(status(e(2, 11, 22, { typ: 'N' }))).toBe('abweichung');
  });
  it('hinter „Sturz“ dürfen Synkope und Krampfanfall stecken', () => {
    expect(status(e(3, 12, 23))).toBe('passt');
    expect(status(e(3, 12, 21))).toBe('passt');
    expect(vermuteFach('diagnose', 'Sturz')).toEqual(['trauma']);
  });
  it('die eigene Bewertung „Passend“ geht vor, die Schwere nicht', () => {
    expect(status(e(1, 10, 21, { alarmBewertung: 'passend' }))).toBe('passt');
    expect(status(e(1, 10, 20, { alarmBewertung: 'hoch' }))).toBe('passt');
    expect(status(e(1, 10, 21, { alarmBewertung: 'hoch' }))).toBe('abweichung');
  });
  it('ohne Fachgruppe bleibt es offen; ein Meldebild ohne Gruppe weicht dem Stichwort', () => {
    expect(status(e(1, 10, 24))).toBe('offen');
    expect(status(e(1, 13, 20))).toBe('passt');
    expect(status(e(1, 13, 25))).toBe('passt');
    expect(berechneTriage([e(1, 10, 24)], katalog)).toMatchObject({ vergleichbar: 0, abweichend: 0, ohneFachgruppe: 1 });
  });
  it('nichts zu vergleichen ohne Diagnose oder bei der Feuerwehr', () => {
    expect(status(e(1, 10, undefined))).toBeNull();
    expect(status(e(1, 10, 20, { typ: 'H' }))).toBeNull();
  });
  it('die eigene Zuordnung geht vor dem Vorschlag', () => {
    expect(fachVon({ typ: 'diagnose', name: 'Krampfanfall', fach: ['trauma'] })).toEqual(['trauma']);
    expect(fachVon({ typ: 'diagnose', name: 'Krampfanfall', fach: [] })).toEqual([]);
  });
  it('jeder Eintrag der Startlisten hat eine Gruppe', () => {
    expect(DIAGNOSEN.filter((n) => vermuteFach('diagnose', n).length === 0)).toEqual([]);
    expect(MELDEBILDER.filter((n) => vermuteFach('meldebild', n).length === 0)).toEqual([]);
  });
});

describe('Abweichung prüfen', () => {
  const offen = (x: Einsatz) => abweichungZuPruefen(x, katalog);
  const geprueft = (x: Einsatz): Einsatz => ({ ...x, abweichungGeprueft: pruefSchluessel(vergleicheFach(x, katalog)!) });

  it('markiert Abweichungen und fehlende Fachgruppen, sonst nichts', () => {
    expect(offen(e(1, 10, 21))).toBe(true);
    expect(offen(e(1, 10, 24))).toBe(true);
    expect(offen(e(1, 10, 20))).toBe(false);
    expect(offen(e(1, 10, undefined))).toBe(false);
    expect(offen(e(1, 10, 21, { alarmBewertung: 'passend' }))).toBe(false);
  });
  it('ist nach dem Bestätigen erledigt, zählt aber weiter als Abweichung', () => {
    const x = geprueft(e(1, 10, 21));
    expect(offen(x)).toBe(false);
    expect(berechneTriage([x, e(1, 10, 21)], katalog)).toMatchObject({ abweichend: 2, abweichungPruefen: 1 });
  });
  it('kommt wieder, wenn sich Angaben oder Fachgruppe ändern', () => {
    expect(offen({ ...geprueft(e(1, 10, 21)), diagnoseId: 23 })).toBe(true);
    expect(offen({ ...geprueft(e(1, 10, 21)), leitstelleDiagnoseId: undefined })).toBe(true);
    const x = geprueft(e(1, 10, 24));
    expect(offen(x)).toBe(false);
    expect(abweichungZuPruefen(x, new Map([...katalog, [24, { ...katalog.get(24)!, fach: ['psych' as const] }]]))).toBe(true);
  });
});

describe('Umstellung von 1.8.0', () => {
  beforeEach(async () => {
    await Promise.all([db.dienste.clear(), db.einsaetze.clear(), db.uebungen.clear(), db.katalog.clear(), db.meta.clear()]);
    const k = (id: number, typ: KatalogEintrag['typ'], name: string) => ({ id, typ, name, aktiv: true });
    await db.katalog.bulkAdd([k(1, 'kategorie', 'VU'), k(2, 'diagnose', 'Fahrradsturz'), k(3, 'diagnose', 'Kopfplatzwunde'), k(4, 'diagnose', 'Sturz'), k(5, 'diagnose', 'Reitunfall')]);
    await db.meta.put({ key: 'seedVersion', value: 5 });
    await db.dienste.add({ id: 1, sollBeginn: 1, sollEnde: 100, beginn: 1, ende: 100 } as Dienst);
    await db.einsaetze.bulkAdd([
      e(1, 2, 3, { id: 1, alarm: 10, status1: 20 }),
      e(1, 5, 5, { id: 2, alarm: 30, status1: 40 }),
      e(1, 4, 3, { id: 3, alarm: 50, status1: 60, notiz: 'bleibt' }),
      e(1, undefined, 3, { id: 4, alarm: 70, status1: 80 }),
    ]);
  });

  const pruefe = async () => {
    const kat = new Map((await db.katalog.toArray()).map((k) => [k.id!, k]));
    const liste = await db.einsaetze.orderBy('id').toArray();
    expect(liste.map((x) => kat.get(x.leitstelleDiagnoseId!)?.name)).toEqual(['Fahrradsturz', 'Reitunfall', 'Sturz', undefined]);
    expect(liste.filter((x) => x.leitstelleDiagnoseId != null).every((x) => kat.get(x.leitstelleDiagnoseId!)!.typ === 'meldebild')).toBe(true);
    expect(liste.map((x) => x.diagnoseId)).toEqual([3, 5, 3, 3]);
    expect(liste[2].notiz).toBe('bleibt');
    // Nur für die Leitstelle benutzt: bei den Diagnosen ausgeblendet. Auch als Befund benutzt oder Startliste: bleibt.
    expect([2, 3, 4, 5].map((id) => kat.get(id)!.aktiv)).toEqual([false, true, true, true]);
    expect([...kat.values()].filter((k) => k.typ === 'meldebild' && k.name === 'Fahrradsturz')).toHaveLength(1);
    expect(berechneTriage(liste, kat)).toMatchObject({ vergleichbar: 4, abweichend: 0 });
    expect((await db.meta.get('seedVersion'))?.value).toBe(SEED_VERSION);
  };

  it('verschiebt „Laut Leitstelle“ in die Liste der Meldebilder, ohne Einsätze zu verlieren', async () => {
    await sorgeFuerStartlisten();
    await pruefe();
    await sorgeFuerStartlisten();
    await pruefe();
  });

  it('stellt auch eine Sicherung aus 1.8.0 beim Einspielen um', async () => {
    const alt = { ...(await erzeugeBackup()), version: 3 };
    await stelleWiederHer(pruefeBackup(JSON.parse(JSON.stringify(alt))));
    await pruefe();
    await stelleWiederHer(pruefeBackup(JSON.parse(JSON.stringify(await erzeugeBackup()))));
    await pruefe();
  });
});
