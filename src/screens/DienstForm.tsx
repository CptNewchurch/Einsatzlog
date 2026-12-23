import { useEffect, useMemo, useRef, useState } from 'react';
import { angepassteEinsaetze, pruefeWechsel } from '../domain/funktion';
import { loescheDienst, speichereDienst, speichereUebung } from '../db/speichern';
import { berechneDienstEingabe, dienstArt, sollDauerStunden, sollText, type DienstArt } from '../domain/dienst';
import {
  datumInput,
  endeNachDauer,
  fmtDatumKurz,
  fmtDatumZeit,
  fmtSaldo,
  fmtZeit,
  naechsteUhrzeit,
  parseUhrzeit,
  regelUhrzeit,
  zeitpunkt,
  datumVorTagen,
} from '../domain/time';
import { DIENSTART_NAME, type Dienst, type Dienstart } from '../domain/types';
import { dienstSaldo } from '../domain/zeiten';
import { navigate, zurueck } from '../router';
import { dienstTitel, useDaten } from '../state/daten';
import { Abschnitt, Aufklappen, Chip, ChipReihe, Feld, Knopf, Leer, Meldung, Segment, Stepper, TextFeld, Toggle, ZeitFeld } from '../ui/controls';
import { KatalogAuswahl } from '../ui/katalogwahl';
import { ohneLeere, useKatalogListe } from '../ui/katalogListen';
import { Bestaetigung, useToast } from '../ui/overlays';
import { Seite } from '../ui/seite';

interface Props {
  /** Ohne Angabe wird ein neuer Dienst angelegt. */
  id?: number;
  /** Klappt die Über- und Minusstunden direkt auf. */
  zeitenOffen?: boolean;
  /** Öffnet das Formular gleich mit einem neuen, leeren Funktionswechsel. */
  neuerWechsel?: boolean;
  /** Neuer Zusatzdienst (bei bestehendem Dienst gilt dessen Art). */
  zusatz?: boolean;
  /** Neuer reiner Übungsdienst (bei bestehendem Dienst gilt dessen Art). */
  uebung?: boolean;
}

/** Vor 12 Uhr ist meist der Dienst von gestern gemeint, der gerade zu Ende ging. */
function vorschlagDatum(jetzt: Date): string {
  return datumVorTagen(jetzt.getTime(), jetzt.getHours() < 12 ? 1 : 0);
}

export function DienstForm({ id, zusatz: zusatzNeu, uebung: uebungNeu, zeitenOffen, neuerWechsel }: Props) {
  const daten = useDaten();
  const { dienstMap, einst } = daten;
  const bestehend = id != null ? dienstMap.get(id) : undefined;
  if (id != null && !bestehend) {
    return (
      <Seite titel="Dienst" zurueckZu="/">
        <Leer titel="Dienst nicht gefunden" text="Dieser Dienst existiert nicht mehr." aktion={<Knopf onClick={() => navigate('/')}>Zur Dienstliste</Knopf>} />
      </Seite>
    );
  }
  return (
    <Formular
      key={id ?? (uebungNeu ? 'uebung' : zusatzNeu ? 'zusatz' : 'neu')}
      bestehend={bestehend}
      zusatz={bestehend ? !!bestehend.zusatzdienst : !!zusatzNeu}
      uebungsdienst={bestehend ? !!bestehend.uebungsdienst : !!uebungNeu}
      regelBeginn={einst.regelBeginn}
      zeitenOffen={!!zeitenOffen}
      neuerWechsel={!!neuerWechsel}
    />
  );
}

/** Ein Funktionswechsel im Formular; `key` hält die Zeile beim Entfernen anderer stabil. */
interface WechselZeile {
  key: number;
  ab: string;
  wache: number[];
  fahrzeug: number[];
  rolle: number[];
}

interface FormProps {
  bestehend?: Dienst;
  zusatz: boolean;
  uebungsdienst: boolean;
  regelBeginn: string;
  zeitenOffen: boolean;
  neuerWechsel: boolean;
}

function Formular({ bestehend, zusatz, uebungsdienst, regelBeginn, zeitenOffen, neuerWechsel }: FormProps) {
  const daten = useDaten();
  const toast = useToast();
  const { einst } = daten;
  const neu = !bestehend;
  /** Zusatz- und Übungsdienste haben keinen Plan: freie Zeiten, nichts vorbelegt, keine Über- und Minusstunden. */
  const frei = zusatz || uebungsdienst;
  const dienstName = uebungsdienst ? 'Übungsdienst' : zusatz ? 'Zusatzdienst' : 'Dienst';

  const wachen = useKatalogListe(frei ? 'standort' : 'wache');
  const fahrzeuge = useKatalogListe('fahrzeug');
  const rollen = useKatalogListe('rolle');
  const arten = useKatalogListe('uebungsart');

  /* ---- Anfangswerte ---- */
  const start = useMemo(() => {
    const jetzt = new Date();
    if (bestehend) {
      const art: DienstArt = frei ? 'andere' : dienstArt(bestehend, regelBeginn);
      return {
        datum: datumInput(frei ? bestehend.beginn : bestehend.sollBeginn),
        art,
        beginnUhr: fmtZeit(frei ? bestehend.beginn : bestehend.sollBeginn),
        dauer: sollDauerStunden(bestehend) ?? 12,
        endeUhr: frei ? fmtZeit(bestehend.ende) : '',
        istBeginn: !frei && bestehend.beginn !== bestehend.sollBeginn ? fmtZeit(bestehend.beginn) : '',
        istEnde: !frei && bestehend.ende !== bestehend.sollEnde ? fmtZeit(bestehend.ende) : '',
        wache: bestehend.wacheId != null ? [bestehend.wacheId] : [],
        fahrzeug: bestehend.fahrzeugId != null ? [bestehend.fahrzeugId] : [],
        rolle: bestehend.rolleId != null ? [bestehend.rolleId] : [],
        notiz: bestehend.notiz ?? '',
      };
    }
    // Neuer Regeldienst: üblicher Dienst, Wache/Fahrzeug/Rolle vom letzten Mal.
    // Neuer Zusatz- oder Übungsdienst: bewusst nichts vorbelegt.
    return {
      datum: frei ? datumInput(jetzt.getTime()) : vorschlagDatum(jetzt),
      art: (frei ? 'andere' : '24') as DienstArt,
      beginnUhr: frei ? '' : regelBeginn,
      dauer: 24,
      endeUhr: '',
      istBeginn: '',
      istEnde: '',
      wache: frei || einst.standardWacheId == null ? [] : [einst.standardWacheId],
      fahrzeug: frei || einst.standardFahrzeugId == null ? [] : [einst.standardFahrzeugId],
      rolle: frei || einst.standardRolleId == null ? [] : [einst.standardRolleId],
      notiz: '',
    };
    // Nur beim Öffnen auswerten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [datum, setDatum] = useState(start.datum);
  const [art, setArt] = useState<DienstArt>(start.art);
  const [beginnUhr, setBeginnUhr] = useState(start.beginnUhr);
  const [dauer, setDauer] = useState(start.dauer);
  const [endeUhr, setEndeUhr] = useState(start.endeUhr);
  const [dauerChip, setDauerChip] = useState<number | null>(null);
  const [istBeginn, setIstBeginn] = useState(start.istBeginn);
  const [istEnde, setIstEnde] = useState(start.istEnde);
  const [abweichungOffen, setAbweichungOffen] = useState(zeitenOffen || start.istBeginn !== '' || start.istEnde !== '');
  const [wache, setWache] = useState<number[]>(start.wache);
  const [fahrzeug, setFahrzeug] = useState<number[]>(start.fahrzeug);
  const [rolle, setRolle] = useState<number[]>(start.rolle);
  const [wechsel, setWechsel] = useState<WechselZeile[]>(() => {
    const liste = (bestehend?.funktionswechsel ?? []).map((w, key): WechselZeile => ({
      key,
      ab: fmtZeit(w.ab),
      wache: w.wacheId != null ? [w.wacheId] : [],
      fahrzeug: w.fahrzeugId != null ? [w.fahrzeugId] : [],
      rolle: w.rolleId != null ? [w.rolleId] : [],
    }));
    if (!neuerWechsel || uebungsdienst) return liste;
    const letzter = liste[liste.length - 1] ?? start;
    return [...liste, { key: liste.length, ab: '', wache: letzter.wache, fahrzeug: letzter.fahrzeug, rolle: letzter.rolle }];
  });
  const [einsaetzeAnpassen, setEinsaetzeAnpassen] = useState(true);
  const wechselEnde = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (neuerWechsel) wechselEnde.current?.scrollIntoView({ block: 'center' });
  }, [neuerWechsel]);
  const [notiz, setNotiz] = useState(start.notiz);
  /** Nur beim Anlegen eines Übungsdienstes: Art und Thema der ersten Übung, die den ganzen Dienst füllt. */
  const [uebungArt, setUebungArt] = useState<number[]>([]);
  const [uebungThema, setUebungThema] = useState('');
  const [versucht, setVersucht] = useState(false);
  const [loeschen, setLoeschen] = useState(false);
  const [speichert, setSpeichert] = useState(false);

  /* ---- Zeiten berechnen ---- */
  const regel = regelUhrzeit(regelBeginn);
  const regelText = `${String(regel.h).padStart(2, '0')}:${String(regel.m).padStart(2, '0')}`;

  const regelErgebnis = useMemo(
    () =>
      berechneDienstEingabe({
        datum,
        beginnUhr: art === 'andere' ? beginnUhr : regelText,
        dauerStunden: art === '24' ? 24 : art === '12' ? 12 : dauer,
        istBeginn,
        istEnde,
      }),
    [datum, art, beginnUhr, dauer, istBeginn, istEnde, regelText],
  );

  const zusatzZeiten = useMemo(() => {
    const s = parseUhrzeit(beginnUhr);
    const e = parseUhrzeit(endeUhr);
    const datumOk = /^\d{4}-\d{2}-\d{2}$/.test(datum);
    const beginn = s && datumOk ? zeitpunkt(datum, s.h, s.m) : null;
    const ende = beginn != null && e ? naechsteUhrzeit(e.h, e.m, beginn, true) : null;
    return { beginn, ende, beginnFehler: !s, endeFehler: !e };
  }, [datum, beginnUhr, endeUhr]);

  const zeiten = frei
    ? zusatzZeiten.beginn != null && zusatzZeiten.ende != null
      ? { sollBeginn: zusatzZeiten.beginn, sollEnde: zusatzZeiten.ende, beginn: zusatzZeiten.beginn, ende: zusatzZeiten.ende }
      : null
    : regelErgebnis.zeiten;

  const saldo = zeiten && !frei ? dienstSaldo(zeiten) : null;

  /* ---- Prüfungen ---- */
  const einsaetze = bestehend ? (daten.einsaetzeNachDienst.get(bestehend.id!) ?? []) : [];
  const uebungen = bestehend ? (daten.uebungenNachDienst.get(bestehend.id!) ?? []) : [];
  const ausserhalb = zeiten ? einsaetze.filter((e) => e.alarm < zeiten.beginn || e.alarm >= zeiten.ende) : [];
  const uebungenAusserhalb = zeiten ? uebungen.filter((u) => u.beginn < zeiten.beginn || u.beginn >= zeiten.ende) : [];
  const uebungenZuSpaet = zeiten ? uebungen.filter((u) => u.ende > zeiten.ende && !uebungenAusserhalb.includes(u)) : [];
  const zuSpaet = zeiten
    ? einsaetze.filter((e) => Math.max(e.status1, e.status2 ?? 0) > zeiten.ende && !ausserhalb.includes(e))
    : [];
  const ueberschneidung = zeiten
    ? daten.dienste.find((d) => d.id !== bestehend?.id && d.beginn < zeiten.ende && zeiten.beginn < d.ende)
    : undefined;

  const fehler: Partial<Record<'datum' | 'beginnUhr' | 'endeUhr' | 'dauer' | 'istBeginn' | 'istEnde', string>> = {};
  if (frei) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) fehler.datum = 'Datum angeben.';
    if (zusatzZeiten.beginnFehler) fehler.beginnUhr = beginnUhr ? 'Uhrzeit wie 18:00 eingeben.' : 'Beginn angeben.';
    if (zusatzZeiten.endeFehler) fehler.endeUhr = endeUhr ? 'Uhrzeit wie 02:00 eingeben.' : 'Ende angeben.';
  } else {
    Object.assign(fehler, regelErgebnis.fehler);
  }
  const zeigeFehler = (f: keyof typeof fehler) => (versucht || (f !== 'datum' && !!{ beginnUhr, endeUhr, dauer: '', istBeginn, istEnde }[f as 'beginnUhr']) ? fehler[f] : undefined);

  const wechselPruefung = zeiten
    ? pruefeWechsel(
        wechsel.map((w) => ({ ab: w.ab, wacheId: w.wache[0], fahrzeugId: w.fahrzeug[0], rolleId: w.rolle[0] })),
        { beginn: zeiten.beginn, ende: zeiten.ende, wacheId: wache[0], fahrzeugId: fahrzeug[0], rolleId: rolle[0] },
      )
    : [];
  const wechselOk = wechselPruefung.every((r) => !r.zeitFehler && !r.funktionFehler);
  const funktionswechsel = wechsel
    .flatMap((w, i) => {
      const ab = wechselPruefung[i]?.ab;
      return ab != null ? [ohneLeere({ ab, wacheId: w.wache[0], fahrzeugId: w.fahrzeug[0], rolleId: w.rolle[0] })] : [];
    })
    .sort((a, b) => a.ab - b.ab);
  const angepasst =
    bestehend && zeiten && wechselOk
      ? angepassteEinsaetze(bestehend, { ...zeiten, wacheId: wache[0], fahrzeugId: fahrzeug[0], rolleId: rolle[0], funktionswechsel }, einsaetze)
      : [];

  /* ---- Aktionen ---- */
  const aendereWechsel = (key: number, patch: Partial<WechselZeile>) => setWechsel((l) => l.map((w) => (w.key === key ? { ...w, ...patch } : w)));
  const neuerWechselZeile = () =>
    setWechsel((l) => {
      const letzter = l[l.length - 1] ?? { wache, fahrzeug, rolle };
      return [...l, { key: Math.max(-1, ...l.map((w) => w.key)) + 1, ab: '', wache: letzter.wache, fahrzeug: letzter.fahrzeug, rolle: letzter.rolle }];
    });

  const jetzt = () => {
    setDatum(datumVorTagen(Date.now(), 0));
    setBeginnUhr(fmtZeit(Date.now()));
    setDauerChip(null);
  };

  const waehleDauer = (stunden: number) => {
    const s = parseUhrzeit(beginnUhr);
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(datum)) {
      setVersucht(true);
      return;
    }
    setDauerChip(stunden);
    setEndeUhr(fmtZeit(endeNachDauer(zeitpunkt(datum, s.h, s.m), stunden)));
  };

  const aendereBeginn = (text: string) => {
    setBeginnUhr(text);
    const s = parseUhrzeit(text);
    if (dauerChip != null && s && /^\d{4}-\d{2}-\d{2}$/.test(datum)) {
      setEndeUhr(fmtZeit(endeNachDauer(zeitpunkt(datum, s.h, s.m), dauerChip)));
    }
  };

  const speichern = async () => {
    setVersucht(true);
    if (!zeiten || Object.keys(fehler).length > 0) return;
    if (ausserhalb.length > 0 || uebungenAusserhalb.length > 0) return;
    if (!wechselOk) {
      toast.zeige('Prüfe die Angaben zum Funktionswechsel.');
      return;
    }
    setSpeichert(true);
    try {
      const dienst: Dienst = ohneLeere({
        ...(bestehend ?? {}),
        sollBeginn: zeiten.sollBeginn,
        sollEnde: zeiten.sollEnde,
        beginn: zeiten.beginn,
        ende: zeiten.ende,
        wacheId: wache[0],
        fahrzeugId: fahrzeug[0],
        rolleId: rolle[0],
        funktionswechsel: funktionswechsel.length > 0 ? funktionswechsel : undefined,
        zusatzdienst: zusatz ? true : undefined,
        uebungsdienst: uebungsdienst ? true : undefined,
        notiz: notiz.trim() || undefined,
      });
      const neueId = await speichereDienst(dienst, einsaetzeAnpassen ? angepasst : []);
      // Die gewählte Übungsart wird zur ersten Übung, die den ganzen Dienst füllt; weitere lassen sich im Dienst ergänzen.
      if (uebungsdienst && neu && uebungArt[0] != null) {
        await speichereUebung(
          ohneLeere({ dienstId: neueId, beginn: zeiten.beginn, ende: zeiten.ende, artId: uebungArt[0], thema: uebungThema.trim() || undefined }),
        );
      }
      toast.zeige(neu ? `${dienstName} angelegt` : `${dienstName} gespeichert`);
      if (neu) navigate(`/dienst/${neueId}`, true);
      else zurueck(`/dienst/${neueId}`);
    } catch {
      toast.zeige('Das Speichern hat nicht geklappt. Bitte noch einmal versuchen.');
      setSpeichert(false);
    }
  };

  const titel = `${dienstName} ${neu ? 'anlegen' : 'bearbeiten'}`;
  const fuss = (
    <div className="knopfreihe knopfreihe--fuss">
      {!neu && (
        <Knopf variante="gefahr" onClick={() => setLoeschen(true)} aria-label="Dienst löschen">
          Löschen
        </Knopf>
      )}
      <Knopf variante="primaer" onClick={() => void speichern()} disabled={speichert}>
        {neu ? `${dienstName} speichern` : 'Speichern'}
      </Knopf>
    </div>
  );

  const heute = datumVorTagen(Date.now(), 0);
  const gestern = datumVorTagen(Date.now(), 1);

  // Die Art eines Dienstes steht beim Anlegen fest; ein Wechsel öffnet das passende leere Formular.
  const gewaehlteDienstart: Dienstart = uebungsdienst ? 'uebung' : zusatz ? 'zusatz' : 'regel';
  const NEU_PFAD: Record<Dienstart, string> = { regel: '/dienst/neu', zusatz: '/dienst/neu/zusatz', uebung: '/dienst/neu/uebung' };

  return (
    <Seite titel={titel} zurueckZu={bestehend ? `/dienst/${bestehend.id}` : '/'} fuss={fuss}>
      {neu && (
        <Segment<Dienstart>
          label="Art des Dienstes"
          klein
          wert={gewaehlteDienstart}
          onChange={(a) => navigate(NEU_PFAD[a], true)}
          optionen={[
            { wert: 'regel', label: DIENSTART_NAME.regel },
            { wert: 'zusatz', label: DIENSTART_NAME.zusatz },
            { wert: 'uebung', label: DIENSTART_NAME.uebung, ton: 'ue' },
          ]}
        />
      )}
      {zusatz && neu && (
        <Meldung art="info">
          Zusatzdienst ohne Vorbelegung. Beginn und Ende bilden den Rahmen für die Einsätze darin. Er zählt nicht zu deinen Über- und Minusstunden.
        </Meldung>
      )}
      {uebungsdienst && neu && (
        <Meldung art="info">
          Reiner Übungsdienst, zum Beispiel ein Übungsabend oder Lehrgangstag. Die ganze Zeit zählt als Übung und nicht zu deinen Über- und Minusstunden.
        </Meldung>
      )}

      <Abschnitt titel={frei ? 'Zeitraum' : 'Dienst'}>
        <Feld label={frei ? 'Beginn am' : 'Datum des Dienstbeginns'} fehler={zeigeFehler('datum')} htmlFor="dienst-datum">
          <ChipReihe label="Datum wählen">
            <Chip aktiv={datum === heute} onClick={() => setDatum(heute)}>Heute</Chip>
            <Chip aktiv={datum === gestern} onClick={() => setDatum(gestern)}>Gestern</Chip>
          </ChipReihe>
          <input
            id="dienst-datum"
            type="date"
            className="eingabe eingabe--datum zahl"
            value={datum}
            onChange={(e) => setDatum(e.target.value)}
          />
        </Feld>

        {frei ? (
          <>
            <ZeitFeld
              label="Beginn"
              wert={beginnUhr}
              onChange={aendereBeginn}
              fehler={zeigeFehler('beginnUhr')}
              hinweis={zusatzZeiten.beginn != null ? fmtDatumZeit(zusatzZeiten.beginn) : undefined}
            />
            <ChipReihe label="Beginn jetzt">
              <Chip gestrichelt onClick={jetzt}>Jetzt</Chip>
            </ChipReihe>
            <ZeitFeld
              label="Ende"
              wert={endeUhr}
              onChange={(t) => {
                setEndeUhr(t);
                setDauerChip(null);
              }}
              fehler={zeigeFehler('endeUhr')}
              hinweis={zusatzZeiten.ende != null ? fmtDatumZeit(zusatzZeiten.ende) : 'Die Uhrzeit nach dem Beginn zählt, höchstens 24 Stunden danach.'}
            />
            <ChipReihe label="Dauer wählen">
              {[4, 6, 8, 12, 24].map((h) => (
                <Chip key={h} klein aktiv={dauerChip === h} onClick={() => waehleDauer(h)}>
                  {h} h
                </Chip>
              ))}
            </ChipReihe>
          </>
        ) : (
          <>
            <Feld label="Art des Dienstes">
              <Segment<DienstArt>
                label="Art des Dienstes"
                wert={art}
                onChange={setArt}
                optionen={[
                  { wert: '24', label: '24 h' },
                  { wert: '12', label: '12 h' },
                  { wert: 'andere', label: 'Andere' },
                ]}
              />
            </Feld>
            {art === 'andere' && (
              <>
                <ZeitFeld label="Geplanter Beginn" wert={beginnUhr} onChange={setBeginnUhr} fehler={zeigeFehler('beginnUhr')} />
                <Feld label="Geplante Dauer" fehler={zeigeFehler('dauer')}>
                  <Stepper label="Dauer in Stunden" wert={dauer} min={1} max={48} onChange={setDauer} einheit="h" />
                </Feld>
              </>
            )}
            {regelErgebnis.zeiten && (
              <p className="hinweis zahl">
                Plan: {sollText(regelErgebnis.zeiten)} · {fmtDatumKurz(regelErgebnis.zeiten.sollBeginn)} bis {fmtDatumKurz(regelErgebnis.zeiten.sollEnde)}
              </p>
            )}
          </>
        )}
      </Abschnitt>

      {!frei && (
        <Aufklappen
          titel="Über- oder Minusstunden"
          zusatz={saldo ? fmtSaldo(saldo.saldoMin) : undefined}
          offen={abweichungOffen}
          onToggle={() => setAbweichungOffen((o) => !o)}
        >
          <p className="hinweis">
            Nur ausfüllen, wenn du von der Planung abweichst: früher da (Übergabe), länger geblieben oder früher abgelöst. Leer bedeutet: wie geplant.
          </p>
          <ZeitFeld
            label="Dienstantritt"
            wert={istBeginn}
            onChange={setIstBeginn}
            optional
            fehler={zeigeFehler('istBeginn')}
            hinweis={regelErgebnis.zeiten ? `Geplant ${fmtZeit(regelErgebnis.zeiten.sollBeginn)}${istBeginn && regelErgebnis.zeiten.beginn !== regelErgebnis.zeiten.sollBeginn ? ` · ${fmtDatumZeit(regelErgebnis.zeiten.beginn)}` : ''}` : undefined}
          />
          <ZeitFeld
            label="Dienstende"
            wert={istEnde}
            onChange={setIstEnde}
            optional
            fehler={zeigeFehler('istEnde')}
            hinweis={regelErgebnis.zeiten ? `Geplant ${fmtZeit(regelErgebnis.zeiten.sollEnde)}${istEnde && regelErgebnis.zeiten.ende !== regelErgebnis.zeiten.sollEnde ? ` · ${fmtDatumZeit(regelErgebnis.zeiten.ende)}` : ''}` : undefined}
          />
          {saldo && saldo.saldoMin !== 0 && (
            <Meldung art="info">
              {saldo.saldoMin > 0 ? 'Überstunden' : 'Minusstunden'}: <strong className="zahl">{fmtSaldo(saldo.saldoMin)}</strong>
              {saldo.vorMin !== 0 && saldo.nachMin !== 0 && (
                <span className="zahl"> ({fmtSaldo(saldo.vorMin)} beim Antritt, {fmtSaldo(saldo.nachMin)} am Ende)</span>
              )}
            </Meldung>
          )}
          {(istBeginn || istEnde) && (
            <Knopf
              variante="text"
              onClick={() => {
                setIstBeginn('');
                setIstEnde('');
              }}
            >
              Auf Plan zurücksetzen
            </Knopf>
          )}
        </Aufklappen>
      )}

      {uebungsdienst && neu && (
        <Abschnitt titel="Übung">
          <KatalogAuswahl
            label="Art der Übung"
            katalogTyp="uebungsart"
            vorschlaege={arten.vorschlaege}
            alle={arten.alle}
            ausgewaehlt={uebungArt}
            onChange={setUebungArt}
            ton="ue"
            nutzung={arten.zaehler}
            namenAusgewaehlt={arten.namen}
            hinweis="Optional. Die Übung füllt den ganzen Dienst. Sollen es mehrere Übungen sein, lass die Art leer und erfasse sie danach einzeln im Dienst."
          />
          {uebungArt.length > 0 && (
            <TextFeld label="Thema" wert={uebungThema} onChange={setUebungThema} maxLength={80} placeholder="z. B. Übungsstrecke" hinweis="Optional. Keine Namen." />
          )}
        </Abschnitt>
      )}

      <Abschnitt titel={uebungsdienst ? 'Ort' : zusatz ? 'Rahmen' : 'Einsatzort und Besetzung'}>
        <KatalogAuswahl
          label={uebungsdienst ? 'Ort / Organisation' : zusatz ? 'Stadt / Organisation' : 'Wache'}
          katalogTyp={frei ? 'standort' : 'wache'}
          vorschlaege={wachen.vorschlaege}
          alle={wachen.alle}
          ausgewaehlt={wache}
          onChange={setWache}
          nutzung={wachen.zaehler}
          namenAusgewaehlt={wachen.namen}
          hinweis={
            uebungsdienst
              ? 'Zum Beispiel „Feuerwehrschule“ oder „Wache 1“. Die Liste wächst mit.'
              : zusatz
                ? 'Zum Beispiel „Leverkusen Rettungsdienst“. Die Liste wächst mit.'
                : undefined
          }
        />
        {!uebungsdienst && (
          <>
            <KatalogAuswahl
              label="Fahrzeug"
              katalogTyp="fahrzeug"
              vorschlaege={fahrzeuge.vorschlaege}
              alle={fahrzeuge.alle}
              ausgewaehlt={fahrzeug}
              onChange={setFahrzeug}
              nutzung={fahrzeuge.zaehler}
              namenAusgewaehlt={fahrzeuge.namen}
            />
            <KatalogAuswahl
              label={zusatz ? 'Funktion' : 'Rolle'}
              katalogTyp="rolle"
              vorschlaege={rollen.vorschlaege}
              alle={rollen.alle}
              ausgewaehlt={rolle}
              onChange={setRolle}
              nutzung={rollen.zaehler}
              namenAusgewaehlt={rollen.namen}
            />
          </>
        )}
        <TextFeld
          label="Notiz"
          wert={notiz}
          onChange={setNotiz}
          mehrzeilig
          maxLength={500}
          hinweis="Keine Patientendaten und keine Namen."
        />
      </Abschnitt>

      {!uebungsdienst && (
        <Abschnitt titel="Funktionswechsel">
          {wechsel.length === 0 && <p className="hinweis">Hast du im Dienst Wache, Fahrzeug oder Rolle gewechselt? Oben steht, womit du begonnen hast.</p>}
          {wechsel.map((w, i) => {
            const r = wechselPruefung[i];
            const name = wechsel.length > 1 ? `Wechsel ${i + 1}` : 'Wechsel';
            return (
              <section key={w.key} className="karte" aria-label={name}>
                <ZeitFeld
                  label={`${name} um`}
                  wert={w.ab}
                  onChange={(ab) => aendereWechsel(w.key, { ab })}
                  fehler={versucht || w.ab.length === 5 ? r?.zeitFehler : undefined}
                  hinweis={r?.ab != null ? `Ab ${fmtDatumZeit(r.ab)}` : undefined}
                  rechts={
                    <ChipReihe label="Zeitpunkt des Wechsels">
                      <Chip klein gestrichelt onClick={() => aendereWechsel(w.key, { ab: fmtZeit(Date.now()) })}>Jetzt</Chip>
                    </ChipReihe>
                  }
                />
                <KatalogAuswahl
                  label={zusatz ? 'Neue Stadt / Organisation' : 'Neue Wache'}
                  katalogTyp={frei ? 'standort' : 'wache'}
                  vorschlaege={wachen.vorschlaege}
                  alle={wachen.alle}
                  ausgewaehlt={w.wache}
                  onChange={(ids) => aendereWechsel(w.key, { wache: ids })}
                  nutzung={wachen.zaehler}
                  namenAusgewaehlt={wachen.namen}
                />
                <KatalogAuswahl
                  label="Neues Fahrzeug"
                  katalogTyp="fahrzeug"
                  vorschlaege={fahrzeuge.vorschlaege}
                  alle={fahrzeuge.alle}
                  ausgewaehlt={w.fahrzeug}
                  onChange={(ids) => aendereWechsel(w.key, { fahrzeug: ids })}
                  nutzung={fahrzeuge.zaehler}
                  namenAusgewaehlt={fahrzeuge.namen}
                />
                <KatalogAuswahl
                  label={zusatz ? 'Neue Funktion' : 'Neue Rolle'}
                  katalogTyp="rolle"
                  vorschlaege={rollen.vorschlaege}
                  alle={rollen.alle}
                  ausgewaehlt={w.rolle}
                  onChange={(ids) => aendereWechsel(w.key, { rolle: ids })}
                  nutzung={rollen.zaehler}
                  namenAusgewaehlt={rollen.namen}
                  fehler={versucht ? r?.funktionFehler : undefined}
                />
                <Knopf variante="text" onClick={() => setWechsel((l) => l.filter((x) => x.key !== w.key))}>
                  Wechsel entfernen
                </Knopf>
              </section>
            );
          })}
          <div ref={wechselEnde} />
          <Knopf onClick={neuerWechselZeile}>{wechsel.length === 0 ? 'Funktionswechsel eintragen' : 'Weiterer Wechsel'}</Knopf>
          {angepasst.length > 0 && (
            <Toggle
              an={einsaetzeAnpassen}
              onChange={setEinsaetzeAnpassen}
              label={angepasst.length === 1 ? 'Einen erfassten Einsatz anpassen' : `${angepasst.length} erfasste Einsätze anpassen`}
              hinweis="Fahrzeug und Rolle folgen der Funktion zur Alarmierung. Was du im Einsatz selbst abweichend eingetragen hast, bleibt."
            />
          )}
        </Abschnitt>
      )}

      {ueberschneidung && (
        <Meldung art="warnung">
          Überschneidet sich mit dem Dienst {dienstTitel(daten, ueberschneidung)} ({fmtZeit(ueberschneidung.beginn)}–{fmtZeit(ueberschneidung.ende)}).
        </Meldung>
      )}
      {ausserhalb.length > 0 && (
        <Meldung art="fehler">
          {ausserhalb.length === 1 ? 'Ein Einsatz liegt' : `${ausserhalb.length} Einsätze liegen`} außerhalb des neuen Zeitraums. Passe Beginn oder Ende an oder ändere zuerst den Einsatz.
        </Meldung>
      )}
      {zuSpaet.length > 0 && (
        <Meldung art="warnung">
          {zuSpaet.length === 1 ? 'Ein Einsatz endet' : `${zuSpaet.length} Einsätze enden`} nach dem Dienstende. Stimmt das Ende?
        </Meldung>
      )}
      {uebungenAusserhalb.length > 0 && (
        <Meldung art="fehler">
          {uebungenAusserhalb.length === 1 ? 'Eine Übung liegt' : `${uebungenAusserhalb.length} Übungen liegen`} außerhalb des neuen Zeitraums. Passe Beginn oder Ende an oder ändere zuerst die Übung.
        </Meldung>
      )}
      {uebungenZuSpaet.length > 0 && (
        <Meldung art="warnung">
          {uebungenZuSpaet.length === 1 ? 'Eine Übung endet' : `${uebungenZuSpaet.length} Übungen enden`} nach dem Dienstende. Stimmt das Ende?
        </Meldung>
      )}

      <Bestaetigung
        offen={loeschen}
        titel="Dienst löschen?"
        gefahr
        jaText="Endgültig löschen"
        text={
          einsaetze.length + uebungen.length > 0
            ? `Der Dienst wird mit ${[
                einsaetze.length > 0 ? `${einsaetze.length} ${einsaetze.length === 1 ? 'Einsatz' : 'Einsätzen'}` : '',
                uebungen.length > 0 ? `${uebungen.length} ${uebungen.length === 1 ? 'Übung' : 'Übungen'}` : '',
              ]
                .filter(Boolean)
                .join(' und ')} gelöscht. Das lässt sich nicht rückgängig machen.`
            : 'Der Dienst wird gelöscht. Das lässt sich nicht rückgängig machen.'
        }
        onNein={() => setLoeschen(false)}
        onJa={async () => {
          if (!bestehend) return;
          await loescheDienst(bestehend.id!);
          setLoeschen(false);
          toast.zeige('Dienst gelöscht');
          navigate('/', true);
        }}
      />
    </Seite>
  );
}
