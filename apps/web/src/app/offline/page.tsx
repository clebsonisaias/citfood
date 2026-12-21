import { Logo } from "@/components/logo";

export default function Offline() {
  return (
    <main className="grid min-h-dvh place-items-center bg-teal p-6 text-center text-white">
      <div className="flex flex-col items-center gap-4">
        <Logo />
        <p className="font-semibold">Você está sem internet.</p>
        <p className="text-sm text-white/80">Assim que a conexão voltar, toque no botão abaixo.</p>
        <a href="/" className="inline-flex min-h-11 items-center rounded-xl bg-white px-5 font-semibold text-teal-deep">
          Tentar de novo
        </a>
      </div>
    </main>
  );
}
