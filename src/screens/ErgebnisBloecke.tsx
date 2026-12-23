import { useState } from 'react';
import {
  AUSGAENGE_RD,
  AUSGANG_INFO,
  BEWERTUNG_INFO,
  BEWERTUNGEN,
  FACHGRUPPEN,
  FACHGRUPPE_NAME,
  type AlarmBewertung,
  type Altersgruppe,
  type Ausgang,
  type KatalogEintrag,
} from '../domain/types';
import { NACA_INFO, type BewertungsVorschlag } from '../domain/triage';
import { aendereKatalogEintrag } from '../db/katalog';
import { fachVon, type FachVergleich } from '../domain/fachgruppe';
import { useDaten } from '../state/daten';
import { Chip, ChipReihe, Feld, Knopf, Meldung, Toggle } from '../ui/controls';
import { KatalogAuswahl } from '../ui/katalogwahl';
import type { KatalogListe } from '../ui/katalogListen';
import { useToast } from '../ui/overlays';
import { NacaBeispiele } from './NacaBeispiele';

/* Bausteine für „Ergebnis und Befund“ und „Alarmierung bewerten“ im Einsatzformular. */

const ALTER: { wert: Altersgruppe; label: string }[] = [
  { wert: 'saeugling', label: 'Säugling' },
  { wert: 'kind', label: 'Kind' },
  { wert: 'erwachsener', label: 'Erwachsene' },
  { wert: 'senior', label: 'Senior' },
];

export function JaNein({ label, wert, onChange, fehler }: { label: string; wert: boolean | null; onChange: (w: boolean | null) => void; fehler?: string }) {
  return (
    <Feld label={label} fehler={fehler}>
      <ChipReihe label={label}>
        <Chip aktiv={wert === true} onClick={() => onChange(wert === true ? null : true)}>
          Ja
        </Chip>
        <Chip aktiv={wert === false} onClick={() => onChange(wert === false ? null : false)}>
          Nein
        </Chip>
      </ChipReihe>
    </Feld>
  );
}

export function AusgangWahl({ wert, onChange }: { wert: Ausgang | null; onChange: (a: Ausgang | null) => void }) {
  return (
    <Feld label="Ergebnis" hinweis={wert ? AUSGANG_INFO[wert].lang : 'Was am Ende tatsächlich geschah.'}>
      <ChipReihe label="Ergebnis des Einsatzes">
        {AUSGAENGE_RD.map((a) => (
          <Chip key={a} klein aktiv={wert === a} onClick={() => onChange(wert === a ? null : a)} titel={AUSGANG_INFO[a].lang}>
            {AUSGANG_INFO[a].kurz}
          </Chip>
        ))}
      </ChipReihe>
    </Feld>
  );
}

export function NacaWahl({ wert, onChange }: { wert: number | null; onChange: (n: number | null) => void }) {
  const [beispiele, setBeispiele] = useState(false);
  const toast = useToast();
  const info = wert != null ? NACA_INFO[wert - 1] : undefined;
  return (
    <Feld label="NACA" hinweis={info ? `${info.roemisch}: ${info.kurz}` : 'Von I (geringfügig) bis VII (Tod). „Beispiele“ hilft bei der Einordnung.'}>
      <ChipReihe label="NACA-Score">
        {NACA_INFO.map((n) => (
          <Chip key={n.wert} klein aktiv={wert === n.wert} onClick={() => onChange(wert === n.wert ? null : n.wert)} titel={`${n.roemisch}: ${n.kurz}`}>
            {n.roemisch}
          </Chip>
        ))}
        <Chip klein gestrichelt onClick={() => setBeispiele(true)} titel="Krankheitsbilder und Verletzungen je NACA-Wert nachschlagen">
          Beispiele
        </Chip>
      </ChipReihe>
      <NacaBeispiele
        offen={beispiele}
        onClose={() => setBeispiele(false)}
        wert={wert}
        onWaehle={(naca) => {
          onChange(naca);
          setBeispiele(false);
          toast.zeige(`NACA ${NACA_INFO[naca - 1].roemisch} übernommen`);
        }}
      />
    </Feld>
  );
}

export function AlterWahl({ wert, onChange }: { wert: Altersgruppe | null; onChange: (a: Altersgruppe | null) => void }) {
  return (
    <Feld label="Altersgruppe">
      <ChipReihe label="Altersgruppe">
        {ALTER.map((a) => (
          <Chip key={a.wert} klein aktiv={wert === a.wert} onClick={() => onChange(wert === a.wert ? null : a.wert)}>
            {a.label}
          </Chip>
        ))}
      </ChipReihe>
    </Feld>
  );
}

interface AlarmierungProps {
  bewertung: AlarmBewertung | null;
  onBewertung: (b: AlarmBewertung | null) => void;
  vorschlag: BewertungsVorschlag | null;
  leitstelle: number[];
  onLeitstelle: (ids: number[]) => void;
  meldebilder: KatalogListe;
  /** Fachlicher Abgleich mit dem Befund vor Ort. */
  vergleich: FachVergleich | null;
  /** Alarmstichwort, z. B. „R-VU“. */
  stichwort: string;
  geprueft: boolean;
  onGeprueft: (an: boolean) => void;
}

/** Eigene Einschätzung der Alarmierung plus der Verdacht, den die Leitstelle genannt hat. */
export function AlarmierungBewerten({ bewertung, onBewertung, vorschlag, leitstelle, onLeitstelle, meldebilder, vergleich, stichwort, geprueft, onGeprueft }: AlarmierungProps) {
  return (
    <>
      <Feld label="Passte die Alarmierung zum Befund?">
        <ChipReihe label="Bewertung der Alarmierung">
          {BEWERTUNGEN.map((b) => (
            <Chip key={b} klein aktiv={bewertung === b} onClick={() => onBewertung(bewertung === b ? null : b)} titel={BEWERTUNG_INFO[b].lang}>
              {BEWERTUNG_INFO[b].kurz}
            </Chip>
          ))}
        </ChipReihe>
      </Feld>
      {vorschlag && vorschlag.bewertung !== bewertung && (
        <Meldung
          art="info"
          aktion={
            <Knopf variante="text" onClick={() => onBewertung(vorschlag.bewertung)}>
              Übernehmen
            </Knopf>
          }
        >
          Vorschlag: <strong>{BEWERTUNG_INFO[vorschlag.bewertung].kurz}</strong>. {vorschlag.grund}
        </Meldung>
      )}
      <KatalogAuswahl
        label="Laut Leitstelle"
        katalogTyp="meldebild"
        vorschlaege={meldebilder.vorschlaege}
        alle={meldebilder.alle}
        ausgewaehlt={leitstelle}
        onChange={onLeitstelle}
        klein
        maxChips={6}
        nutzung={meldebilder.zaehler}
        namenAusgewaehlt={meldebilder.namen}
        hinweis="Das Meldebild bei der Alarmierung, z. B. „Fahrradsturz“ oder „AKS“."
      />
      <FachZuordnen id={leitstelle[0]} />
      {vergleich && vergleich.status !== 'offen' && (
        <Meldung art="info">
          {vergleich.status === 'passt' ? 'Passt fachlich zusammen: ' : 'Abweichung: '}
          alarmiert als <strong>{vergleich.quelle.typ === 'kategorie' ? stichwort : vergleich.quelle.name}</strong>, vor Ort <strong>{vergleich.diagnose.name}</strong>.
        </Meldung>
      )}
      {vergleich && vergleich.status !== 'passt' && (
        <Toggle
          an={geprueft}
          onChange={onGeprueft}
          label="Abweichung geprüft"
          hinweis={
            vergleich.status === 'offen'
              ? 'Meldebild, Stichwort oder Diagnose hat noch keine Fachgruppe. Ordne sie zu oder bestätige den Einsatz so.'
              : 'Stimmen deine Angaben, bestätigst du sie hier. Die Abweichung zählt weiter in der Statistik, der Einsatz ist aber nicht mehr zum Prüfen markiert.'
          }
        />
      )}
    </>
  );
}

/** Fragt die Fachgruppe ab, solange ein gewählter Eintrag noch keine hat, z. B. direkt nach „+ Neu“. */
export function FachZuordnen({ id }: { id: number | undefined }) {
  const { katalogMap } = useDaten();
  const eintrag = id == null ? undefined : katalogMap.get(id);
  return eintrag ? <FachFrage key={eintrag.id} eintrag={eintrag} /> : null;
}

function FachFrage({ eintrag }: { eintrag: KatalogEintrag }) {
  // Bleibt nach dem ersten Antippen stehen, damit sich mehrere Gruppen wählen lassen.
  const [noetig] = useState(() => fachVon(eintrag).length === 0);
  if (!noetig) return null;
  const fach = fachVon(eintrag);
  return (
    <Feld label={`Fachgruppe von „${eintrag.name}“`} hinweis="Einmal zuordnen, mehrere sind möglich. Danach vergleicht die App Alarmierung und Befund.">
      <ChipReihe label="Fachgruppe">
        {FACHGRUPPEN.map((g) => (
          <Chip
            key={g}
            klein
            aktiv={fach.includes(g)}
            onClick={() => void aendereKatalogEintrag(eintrag.id!, { fach: fach.includes(g) ? fach.filter((x) => x !== g) : [...fach, g] })}
          >
            {FACHGRUPPE_NAME[g]}
          </Chip>
        ))}
      </ChipReihe>
    </Feld>
  );
}
