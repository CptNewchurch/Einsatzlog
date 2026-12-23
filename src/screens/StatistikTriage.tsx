import { NACA_GRUPPE_INFO, NACA_INFO, NACA_LEICHT_MAX, NACA_NOTARZT_AB } from '../domain/triage';
import { transportZahlen, type TriageStatistik } from '../domain/triageStats';
import { fmtZahl } from '../domain/time';
import { AUSGANG_INFO, BEWERTUNG_INFO, BEWERTUNGEN, type Ausgang, type AusgangAlt } from '../domain/types';
import { ausgangName, istAusgangAlt } from '../domain/ausgangMigration';
import { Balken, ChartKarte } from '../ui/charts';
import { Abschnitt, Meldung } from '../ui/controls';
import { Kpi, KpiRaster } from '../ui/kpi';
import { prozent } from '../ui/zahlen';

const MAX_DIAGNOSEN = 8;
const MAX_ABWEICHUNGEN = 10;
const roemisch = (wert: number) => NACA_INFO[wert - 1].roemisch;
const anteil = (n: number, gesamt: number) => `${prozent(n, gesamt)} (${fmtZahl(n)} von ${fmtZahl(gesamt)})`;

interface Props {
  t: TriageStatistik;
  zeitraum: string;
}

/** Ergebnis, Schweregrad, Alarmierung und Diagnosen – wie gut Stichwort und Befund zusammenpassten. */
export function TriageAbschnitte({ t, zeitraum }: Props) {
  if (t.rd + t.fw === 0) return null;
  return (
    <>
      <ErgebnisAbschnitt t={t} zeitraum={zeitraum} />
      {t.rd > 0 && (
        <>
          <NacaAbschnitt t={t} zeitraum={zeitraum} />
          <AlarmierungAbschnitt t={t} />
          <DiagnosenAbschnitt t={t} zeitraum={zeitraum} />
        </>
      )}
    </>
  );
}

function ErgebnisAbschnitt({ t, zeitraum }: Props) {
  const anzahl = (a: Ausgang | AusgangAlt) => t.ergebnis.find((e) => e.ausgang === a)?.n ?? 0;
  const fehleinsaetze = t.fehleinsaetzeRd + t.fehleinsaetzeFw;
  const hilfeleistungen = anzahl('hilfeleistung');
  // Transporte insgesamt, aufgeteilt nach NA; ambulante Versorgung (Transportverzicht) bleibt davon getrennt.
  const { gesamt: transporte, mitNa, ohneNa, ambulant, ambulantNa, ambulantRtw, tod } = transportZahlen(t.ergebnis);
  const alle = t.rd + t.fw;

  if (t.rd === 0) {
    return (
      <Abschnitt titel="Fehleinsätze">
        <KpiRaster>
          <Kpi wert={fmtZahl(fehleinsaetze)} label="Fehleinsätze" ton="fw" zusatz={`${prozent(fehleinsaetze, alle)} der Einsätze`} />
        </KpiRaster>
      </Abschnitt>
    );
  }

  const zeilen = t.ergebnis
    .filter((e) => e.n > 0)
    .map((e) => ({
      label: e.ausgang ? (istAusgangAlt(e.ausgang) ? `${ausgangName(e.ausgang)} (alt, prüfen)` : ausgangName(e.ausgang)) : 'Nicht erfasst',
      wert: e.n,
      ton: e.ausgang ? ('rd' as const) : ('neutral' as const),
      zusatz: `(${prozent(e.n, t.rd)})`,
    }));
  // Die Reihenfolge der Auswahl im Formular beibehalten, „Nicht erfasst“ zuletzt.
  const reihenfolge = (l: string) => {
    if (l === 'Nicht erfasst') return 99;
    const i = Object.values(AUSGANG_INFO).findIndex((x) => x.kurz === l);
    return i >= 0 ? i : 50;
  };
  zeilen.sort((a, b) => reihenfolge(a.label) - reihenfolge(b.label));

  return (
    <Abschnitt titel="Ergebnis der Einsätze">
      {t.ergebnisErfasst === 0 ? (
        <p className="hinweis">
          In {zeitraum} ist noch bei keinem Rettungsdiensteinsatz ein Ergebnis erfasst. Du trägst es im Einsatz unter „Ergebnis und Befund“ ein: Transport, ambulante Versorgung, Fehleinsatz und mehr.
        </p>
      ) : (
        <>
          {t.ergebnisPruefen > 0 && (
            <Meldung art="warnung">
              {t.ergebnisPruefen === 1 ? 'Bei einem Einsatz' : `Bei ${fmtZahl(t.ergebnisPruefen)} Einsätzen`} ist das Ergebnis zu prüfen: Es gibt das gespeicherte Ergebnis so nicht mehr, oder es lässt sich jetzt genauer angeben. Bis dahin zählen sie in ihrer groben Gruppe mit. In der Einsatzliste findest du sie mit dem Filter „Ergebnis prüfen“.
            </Meldung>
          )}
          <KpiRaster>
            <Kpi
              wert={fmtZahl(transporte)}
              label="Transport"
              ton="rd"
              zusatz={
                <>
                  {prozent(transporte, t.ergebnisErfasst)} der erfassten
                  {mitNa + ohneNa > 0 && (
                    <>
                      <br />
                      davon {fmtZahl(mitNa)}&nbsp;mit&nbsp;NA, {fmtZahl(ohneNa)}&nbsp;ohne&nbsp;NA
                    </>
                  )}
                </>
              }
            />
            <Kpi
              wert={fmtZahl(ambulant)}
              label="Ambulant versorgt"
              ton="rd"
              zusatz={
                <>
                  {prozent(ambulant, t.ergebnisErfasst)} der erfassten
                  {ambulant > 0 && (
                    <>
                      <br />
                      davon {fmtZahl(ambulantNa)}&nbsp;NA, {fmtZahl(ambulantRtw)}&nbsp;RTW
                    </>
                  )}
                </>
              }
            />
            <Kpi wert={fmtZahl(anzahl('verweigerung'))} label="Transportverweigerung" ton="rd" zusatz={`${prozent(anzahl('verweigerung'), t.ergebnisErfasst)} der erfassten`} />
            <Kpi wert={fmtZahl(tod)} label="Todesfälle" ton="rd" zusatz={`${fmtZahl(anzahl('todEinsatzstelle'))} an der Einsatzstelle, ${fmtZahl(anzahl('todAufgefunden'))} aufgefunden`} />
            <Kpi wert={fmtZahl(hilfeleistungen)} label="Sonstige Hilfeleistung" ton="rd" zusatz="Ohne Notfall" />
            <Kpi wert={fmtZahl(fehleinsaetze)} label="Fehleinsätze" zusatz={`${prozent(fehleinsaetze, alle)} der Einsätze`} />
          </KpiRaster>
          <ChartKarte
            titel="Ergebnis im Rettungsdienst"
            untertitel={`${fmtZahl(t.ergebnisErfasst)} von ${fmtZahl(t.rd)} Einsätzen mit Ergebnis`}
            tabelle={{
              kopf: ['Ergebnis', 'Anzahl', 'Anteil'],
              zeilen: zeilen.map((z) => [z.label, z.wert, prozent(z.wert, t.rd)]),
            }}
          >
            <Balken zeilen={zeilen} />
          </ChartKarte>
          {t.hilfeleistungen.length > 0 && (
            <ChartKarte
              titel="Sonstige Hilfeleistungen"
              untertitel={`${fmtZahl(hilfeleistungen)} ${hilfeleistungen === 1 ? 'Einsatz' : 'Einsätze'} nach Stichwort`}
              tabelle={{ kopf: ['Stichwort', 'Anzahl'], zeilen: t.hilfeleistungen.map((h) => [h.name, h.n]) }}
            >
              <Balken zeilen={t.hilfeleistungen.map((h) => ({ label: h.name, wert: h.n, ton: 'rd' as const, zusatz: `(${prozent(h.n, hilfeleistungen)})` }))} />
            </ChartKarte>
          )}
        </>
      )}
    </Abschnitt>
  );
}

function NacaAbschnitt({ t, zeitraum }: Props) {
  const zeilen = t.naca.map((n) => ({
    label: `NACA ${n.roemisch}`,
    wert: n.n,
    ton: 'rd' as const,
    zusatz: `(${prozent(n.n, t.nacaErfasst)})`,
  }));
  return (
    <Abschnitt titel="Schweregrad (NACA)">
      {t.nacaErfasst === 0 ? (
        <p className="hinweis">
          In {zeitraum} ist noch kein NACA-Wert erfasst. Du wählst ihn im Einsatz unter „Ergebnis und Befund“. Die App ordnet ihn automatisch in leicht, mäßig, schwer oder kritisch ein.
        </p>
      ) : (
        <>
          <ChartKarte
            titel="NACA-Verteilung"
            untertitel={`${fmtZahl(t.nacaErfasst)} von ${fmtZahl(t.rd)} Einsätzen mit NACA`}
            tabelle={{
              kopf: ['NACA', 'Anzahl', 'Anteil'],
              zeilen: t.naca.map((n) => [n.roemisch, n.n, prozent(n.n, t.nacaErfasst)]),
            }}
          >
            <Balken zeilen={zeilen} />
          </ChartKarte>

          <div className="tabelle-huelle">
            <table className="tabelle tabelle--triage">
              <caption className="tabelle__titel">Schweregrad nach Alarmtyp</caption>
              <thead>
                <tr>
                  <th scope="col">Schweregrad</th>
                  <th scope="col" className="zahl" title="Stichwort R: primär für den RTW">RTW</th>
                  <th scope="col" className="zahl" title="Stichwort N: primär für oder mit dem Notarzt">Notarzt</th>
                  <th scope="col" className="zahl">Gesamt</th>
                </tr>
              </thead>
              <tbody>
                {t.nacaGruppen.map((g) => (
                  <tr key={g.gruppe}>
                    <th scope="row">
                      {NACA_GRUPPE_INFO[g.gruppe].kurz} <span className="tabelle__neben">{NACA_GRUPPE_INFO[g.gruppe].bereich}</span>
                    </th>
                    <td className="zahl">{g.r || '–'}</td>
                    <td className="zahl">{g.n || '–'}</td>
                    <td className="zahl">{g.r + g.n || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hinweis">RTW = Stichwort R, Notarzt = Stichwort N. Gruppen nach NACA: leicht I–II, mäßig III, schwer IV–V, kritisch VI–VII.</p>
        </>
      )}
    </Abschnitt>
  );
}

function AlarmierungAbschnitt({ t }: { t: TriageStatistik }) {
  const { notarztBeiLeicht: nl, rtwBeiSchwer: rs } = t;
  const bereichLeicht = `NACA I–${roemisch(NACA_LEICHT_MAX)}`;
  const bereichSchwer = `NACA ${roemisch(NACA_NOTARZT_AB)}–VII`;
  const abw = t.abweichungen.slice(0, MAX_ABWEICHUNGEN);
  const hatAngaben = t.bewertet > 0 || nl.von > 0 || rs.von > 0 || t.vergleichbar > 0 || t.ohneFachgruppe > 0;

  return (
    <Abschnitt titel="Alarmierung und Befund">
      {!hatAngaben ? (
        <p className="hinweis">
          Hier erscheint, wie oft das Stichwort der Leitstelle zum Befund passte. Du bewertest die Alarmierung im Einsatz unter „Alarmierung bewerten“, dort hältst du auch das Meldebild der Leitstelle fest. „Sonstige Hilfeleistung“ zählt von selbst als zu hoch.
        </p>
      ) : (
        <>
          {t.bewertet > 0 && (
            <>
              <KpiRaster>
                <Kpi wert={fmtZahl(t.bewertung.hoch)} label="Zu hoch alarmiert" ton="rd" zusatz={`${prozent(t.bewertung.hoch, t.bewertet)} der bewerteten`} />
                <Kpi wert={fmtZahl(t.bewertung.passend)} label="Passend" ton="rd" zusatz={`${prozent(t.bewertung.passend, t.bewertet)} der bewerteten`} />
                <Kpi wert={fmtZahl(t.bewertung.niedrig)} label="Zu niedrig alarmiert" ton="rd" zusatz={`${prozent(t.bewertung.niedrig, t.bewertet)} der bewerteten`} />
                <Kpi wert={fmtZahl(t.bewertet)} label="Bewertet" zusatz={`von ${fmtZahl(t.rd)} Einsätzen`} />
              </KpiRaster>
              <ChartKarte
                titel="Bewertung der Alarmierung"
                untertitel={`${fmtZahl(t.bewertet)} bewertete Einsätze`}
                tabelle={{
                  kopf: ['Bewertung', 'Anzahl', 'Anteil'],
                  zeilen: BEWERTUNGEN.map((b) => [BEWERTUNG_INFO[b].kurz, t.bewertung[b], prozent(t.bewertung[b], t.bewertet)]),
                }}
              >
                <Balken
                  zeilen={BEWERTUNGEN.map((b) => ({
                    label: BEWERTUNG_INFO[b].kurz,
                    wert: t.bewertung[b],
                    ton: 'rd' as const,
                    zusatz: `(${prozent(t.bewertung[b], t.bewertet)})`,
                  }))}
                />
              </ChartKarte>
            </>
          )}

          {(nl.von > 0 || rs.von > 0) && (
            <>
              <KpiRaster>
                {nl.von > 0 && <Kpi wert={fmtZahl(nl.n)} label="Notarztalarm, leicht erkrankt" ton="rd" zusatz={`${bereichLeicht}: ${anteil(nl.n, nl.von)}`} />}
                {rs.von > 0 && <Kpi wert={fmtZahl(rs.n)} label="RTW-Alarm, schwer erkrankt" ton="rd" zusatz={`${bereichSchwer}: ${anteil(rs.n, rs.von)}`} />}
              </KpiRaster>
              <p className="hinweis">Gerechnet wird aus dem NACA-Wert, ohne dass du etwas bewerten musst. Anteil an allen Notarzt- bzw. RTW-Stichworten mit NACA.</p>
            </>
          )}

          {t.vergleichbar > 0 ? (
            <div>
              <h3 className="tabelle__titel">Leitstelle und Befund</h3>
              {abw.length === 0 ? (
                <p className="hinweis">Keine Abweichung: Alarmierung und Befund passten fachlich zusammen.</p>
              ) : (
                <ul className="abweichungen">
                  {abw.map((a) => (
                    <li key={`${a.leitstelle}-${a.diagnoseId}`} className="abweichung">
                      <dl className="abweichung__paar">
                        <div>
                          <dt>Alarmiert</dt>
                          <dd>{a.leitstelle}</dd>
                        </div>
                        <div>
                          <dt>Vor Ort</dt>
                          <dd>{a.diagnose}</dd>
                        </div>
                      </dl>
                      <span className="abweichung__n zahl" aria-label={`${a.n} mal`}>
                        {a.n}×
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="hinweis">
                Bei {fmtZahl(t.vergleichbar)} {t.vergleichbar === 1 ? 'Einsatz' : 'Einsätzen'} lässt sich der Befund mit der Alarmierung vergleichen, {fmtZahl(t.abweichend)}× passte er fachlich nicht
                {t.abweichungen.length > abw.length ? `, die ${abw.length} häufigsten Paare siehst du hier` : ''}. Verglichen wird die Fachgruppe von Meldebild und Verdachtsdiagnose, ohne Meldebild die des Stichworts.
              </p>
            </div>
          ) : (
            <p className="hinweis">Wähle im Einsatz eine Verdachtsdiagnose. Dann siehst du hier, wo Alarmierung und Befund auseinanderlagen.</p>
          )}
          {t.abweichungPruefen > 0 && (
            <Meldung art="info">
              {t.abweichungPruefen === 1 ? 'Ein Einsatz ist' : `${fmtZahl(t.abweichungPruefen)} Einsätze sind`} noch zu prüfen. In der Einsatzliste findest du sie mit dem Filter „Abweichung prüfen“.
            </Meldung>
          )}
          {t.ohneFachgruppe > 0 && (
            <p className="hinweis">
              {fmtZahl(t.ohneFachgruppe)} {t.ohneFachgruppe === 1 ? 'Einsatz fehlt' : 'Einsätze fehlen'} im Vergleich, weil eine Fachgruppe nicht zugeordnet ist. Du ergänzt sie unter Mehr → Listen pflegen bei „Meldebilder“, „Verdachtsdiagnosen“ oder „Stichworte“.
            </p>
          )}
        </>
      )}
    </Abschnitt>
  );
}

function DiagnosenAbschnitt({ t, zeitraum }: Props) {
  return (
    <Abschnitt titel="Verdachtsdiagnosen">
      {t.diagnosenErfasst === 0 ? (
        <p className="hinweis">In {zeitraum} ist noch keine Verdachtsdiagnose erfasst. Du wählst sie im Einsatz unter „Ergebnis und Befund“, die Liste wächst mit.</p>
      ) : (
        <ChartKarte
          titel="Häufigste Verdachtsdiagnosen"
          untertitel={
            t.diagnosen.length > MAX_DIAGNOSEN
              ? `Die ${MAX_DIAGNOSEN} häufigsten von ${t.diagnosen.length} · ${fmtZahl(t.diagnosenErfasst)} von ${fmtZahl(t.rd)} Einsätzen`
              : `${fmtZahl(t.diagnosenErfasst)} von ${fmtZahl(t.rd)} Einsätzen mit Diagnose`
          }
          tabelle={{
            kopf: ['Diagnose', 'Anzahl', 'Anteil'],
            zeilen: t.diagnosen.slice(0, 60).map((d) => [d.name, d.n, prozent(d.n, t.diagnosenErfasst)]),
          }}
        >
          <Balken
            zeilen={t.diagnosen.slice(0, MAX_DIAGNOSEN).map((d) => ({
              label: d.name,
              wert: d.n,
              ton: 'rd' as const,
            }))}
          />
        </ChartKarte>
      )}
    </Abschnitt>
  );
}

