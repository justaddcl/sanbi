export const GET = () => {
  if (process.env.SANBI_E2E !== "1") {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const instance = process.env.SANBI_E2E_INSTANCE;
  return Response.json(
    { status: "ok" },
    {
      headers: instance ? { "x-sanbi-e2e-instance": instance } : undefined,
    },
  );
};
