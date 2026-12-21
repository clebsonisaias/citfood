import { Logo } from "@/components/logo";

export default function Offline() {
  return (
    <main className="grid min-h-dvh place-items-center bg-teal p-6 text-center text-white">
      <div className="flex flex-col items-center gap-4">
        <Logo />
        <p className="font-semibold">Você está sem internet.</p>
        <p className="text-sm text-white/80">Assim que a conexão voltar, é só recarregar a página.</p>
      </div>
    </main>
  );
}
