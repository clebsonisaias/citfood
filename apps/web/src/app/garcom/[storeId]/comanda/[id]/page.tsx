import { TabClient } from "./tab-client";

export default async function ComandaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TabClient id={id} />;
}
