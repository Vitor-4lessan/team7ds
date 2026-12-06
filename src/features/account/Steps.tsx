import { STEPS } from "@/content/clan";

/** "Como entrar": quatro etapas, com barra vermelha à esquerda e número em mono (sem prazos). */
export function Steps({ className }: { className?: string }) {
  return (
    <ol className={`m-0 grid list-none gap-4 p-0 ${className ?? ""}`}>
      {STEPS.map((s) => (
        <li key={s.n} className="t7-step">
          <p className="t7-mono text-sm text-red">{s.n}</p>
          <h3 className="t7-h3">{s.title}</h3>
          <p className="mt-1 text-sm text-text-2">{s.text}</p>
        </li>
      ))}
    </ol>
  );
}
