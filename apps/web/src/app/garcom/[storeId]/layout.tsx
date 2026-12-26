import { SalonProvider } from "./salon";

export default async function SalonLayout({ children, params }: { children: React.ReactNode; params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  return <SalonProvider storeId={storeId}>{children}</SalonProvider>;
}
