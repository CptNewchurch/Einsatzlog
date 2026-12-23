import { nameKey } from './katalogLogik';
import { bereichVon, type Einsatz, type Fachgruppe, type KatalogEintrag, type KatalogTyp } from './types';

/*
 * Fachlicher Abgleich zwischen Alarmierung und Befund.
 *
 * Meldebild („Fahrradsturz“) und Verdachtsdiagnose („Kopfplatzwunde“) sind verschiedene Dinge und stehen in
 * verschiedenen Listen. Verglichen wird deshalb die Fachgruppe: Haben beide eine gemeinsam, passt es.
 */

/** Listen, deren Einträge eine Fachgruppe haben. */
export const hatFachgruppe = (typ: KatalogTyp): boolean => typ === 'diagnose' || typ === 'meldebild' || typ === 'kategorie';

/** Der erste Treffer gilt; Spezielles steht deshalb vor Allgemeinem. Verglichen wird in Kleinschreibung. */
const REGELN: [RegExp, Fachgruppe[]][] = [
  [/kein pathologischer befund|hilflos|soziale indikation/, ['sonstige']],
  [/reanimation|herz-kreislauf-stillstand|kreislaufstillstand/, ['intern', 'trauma']],
  [/sch(ä|ae)del-hirn|\bsht\b|gehirnersch|commotio/, ['trauma', 'neuro']],
  [/hirnblutung|subarachnoidal|\bsab\b|intrazerebral/, ['neuro']],
  [/gi-blutung|gastrointestinal|magenblutung|bluterbrechen|teerstuhl/, ['intern']],
  [/geburt|schwanger|gyn(ä|ae)kolog|vaginal|entbindung|wehen/, ['gyn']],
  [/intox|vergiftung|alkohol|drogen|(ü|ue)berdosis/, ['intern', 'psych']],
  [/psych|suizid|panik|angst|hyperventilation|erregungszustand|delir/, ['psych']],
  [/bewusstlos|synkope|kollaps|schwindel|vigilanz|bewusstseinsst(ö|oe)rung/, ['intern', 'neuro']],
  [/neuro|schlaganfall|\btia\b|apoplex|krampf|epilep|kopfschmerz|migr(ä|ae)ne|l(ä|ae)hmung|mening/, ['neuro']],
  [/bauch|abdom|kolik|appendi|ileus/, ['trauma', 'intern']],
  [/r(ü|ue)ckenschmerz|lumbago|bandscheibe|chirurg/, ['trauma']],
  [/sturz|unfall|\bvu\b|trauma|verletz|wunde|blutung|fraktur|bruch\b|prellung|luxation|distorsion|verstauch|schnitt|stich|biss|amputation|verbrenn|verbr(ü|ue)h|quetsch|sch(ü|ue)rf|polytrauma|absturz/, ['trauma']],
  [
    /intern|koronar|\baks\b|\bacs\b|infarkt|brustschmerz|thorax|angina|herz|rhythmus|kammer|vorhofflimmern|tachy|brady|hypert|hypot|blutdruck|dyspnoe|atemnot|asthma|copd|(ö|oe)dem|pneumon|embolie|infekt|fieber|sepsis|anaphyl|allerg|glyk(ä|ae)m|zucker|diabet|exsikkose|dehydr|(ü|ue)belkeit|erbrechen|durchfall|az-verschlechterung|allgemeinzustand/,
    ['intern'],
  ],
];

/** Hinter einem bloßen „Sturz“ können auch Synkope oder Krampfanfall stecken; ein Fahrrad- oder Leitersturz ist ein Unfall. */
const STURZ_OHNE_HERGANG = /^(sturz|gest(ü|ue)rzte person|sturz (im haus|zu hause|h(ä|ae)uslich))$/;

/** Vorschlag aus dem Namen; leer, wenn die App den Eintrag nicht einordnen kann. */
export function vermuteFach(typ: KatalogTyp, name: string): Fachgruppe[] {
  if (!hatFachgruppe(typ)) return [];
  const k = nameKey(name);
  if (typ === 'meldebild' && STURZ_OHNE_HERGANG.test(k)) return ['trauma', 'intern', 'neuro'];
  return REGELN.find(([muster]) => muster.test(k))?.[1] ?? [];
}

/** Gültige Gruppen: deine Zuordnung, sonst der Vorschlag aus dem Namen. */
export function fachVon(k: Pick<KatalogEintrag, 'typ' | 'name' | 'fach'> | undefined): Fachgruppe[] {
  if (!k) return [];
  return k.fach ?? vermuteFach(k.typ, k.name);
}

export interface FachVergleich {
  /** „offen“: Einem der beiden Einträge fehlt die Gruppe. */
  status: 'passt' | 'abweichung' | 'offen';
  /** Womit verglichen wurde: das Meldebild oder, wenn keines (mit Gruppe) erfasst ist, die Kategorie des Stichworts. */
  quelle: KatalogEintrag;
  diagnose: KatalogEintrag;
}

/**
 * Passt der Befund fachlich zur Alarmierung? `null`, wenn es nichts zu vergleichen gibt.
 * Deine eigene Bewertung „Passend“ geht vor. „Zu hoch“ und „Zu niedrig“ betreffen die Schwere, nicht das Fach.
 */
export function vergleicheFach(
  e: Pick<Einsatz, 'typ' | 'kategorieId' | 'diagnoseId' | 'leitstelleDiagnoseId' | 'alarmBewertung'>,
  katalog: ReadonlyMap<number, KatalogEintrag>,
): FachVergleich | null {
  if (bereichVon(e.typ) !== 'RD' || e.diagnoseId == null) return null;
  const diagnose = katalog.get(e.diagnoseId);
  const meldebild = e.leitstelleDiagnoseId != null ? katalog.get(e.leitstelleDiagnoseId) : undefined;
  const kategorie = katalog.get(e.kategorieId);
  if (!diagnose) return null;
  const gleich = !!meldebild && nameKey(meldebild.name) === nameKey(diagnose.name);
  const quelle = meldebild && (gleich || fachVon(meldebild).length > 0) ? meldebild : (kategorie ?? meldebild);
  if (!quelle) return null;
  if (gleich || e.alarmBewertung === 'passend') return { status: 'passt', quelle, diagnose };
  const a = fachVon(quelle);
  const b = fachVon(diagnose);
  if (a.length === 0 || b.length === 0) return { status: 'offen', quelle, diagnose };
  return { status: a.some((g) => b.includes(g)) ? 'passt' : 'abweichung', quelle, diagnose };
}

/** Hält fest, was genau geprüft wurde: Ändern sich Meldebild, Diagnose oder das Ergebnis des Vergleichs, passt er nicht mehr. */
export const pruefSchluessel = (v: FachVergleich): string => `${v.status}:${v.quelle.id}>${v.diagnose.id}`;

/** „Abweichung prüfen“: Alarmierung und Befund weichen ab oder lassen sich ohne Fachgruppe nicht vergleichen, und du hast es noch nicht bestätigt. */
export function abweichungZuPruefen(
  e: Pick<Einsatz, 'typ' | 'kategorieId' | 'diagnoseId' | 'leitstelleDiagnoseId' | 'alarmBewertung' | 'abweichungGeprueft'>,
  katalog: ReadonlyMap<number, KatalogEintrag>,
): boolean {
  const v = vergleicheFach(e, katalog);
  return v != null && v.status !== 'passt' && e.abweichungGeprueft !== pruefSchluessel(v);
}
