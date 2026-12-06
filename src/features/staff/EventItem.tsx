import { Link } from "react-router";
import type { StaffEventView } from "@shared/api-types";
import { parsePlayerCode } from "@shared/code";
import { formatDateTime } from "@/lib/format";
import { staffEventChange, staffEventText } from "@/lib/labels";

/** Evento da equipe: data, ator (`código · nick` ou "Sistema"), frase, antes/depois e a nota interna (só texto). */
export function EventItem({ e, showSubject = false }: { e: StaffEventView; showSubject?: boolean }) {
  const change = staffEventChange(e);
  const subjectId = showSubject && e.subjectCode ? parsePlayerCode(e.subjectCode) : null;
  return (
    <li>
      <p className="t7-mono flex flex-wrap gap-x-2 text-xs text-text-3">
        <time dateTime={e.at}>{formatDateTime(e.at)}</time>
        <span aria-hidden="true">·</span>
        <span>{e.actor ? `${e.actor.code} · ${e.actor.nick}` : "Sistema"}</span>
      </p>
      <p className="mt-1">
        {staffEventText(e)}
        {subjectId ? (
          <>
            {" "}
            <Link to={`/gestao/inscricoes/${subjectId}`} className="t7-mono text-red underline underline-offset-4">
              {e.subjectCode}
            </Link>
          </>
        ) : null}
      </p>
      {change ? (
        <p className="t7-mono mt-1 text-xs break-words text-text-2">
          {change.setting ? `${change.setting} · ` : ""}Antes: {change.before} · Depois: {change.after}
        </p>
      ) : null}
      {e.note ? (
        <div className="mt-2 border-l-2 border-border-strong bg-surface-2 p-3">
          <p className="t7-label">Nota interna</p>
          <p className="mt-1 whitespace-pre-wrap">{e.note}</p>
        </div>
      ) : null}
    </li>
  );
}
