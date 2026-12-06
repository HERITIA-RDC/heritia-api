const base = "http://127.0.0.1:3002/api/v1";
for (const route of ["/content/weekly-treasures", "/content/expeditions", "/content/weekly-treasures?currentWeek=true"]) {
  const response = await fetch(`${base}${route}`);
  const result = await response.json();
  console.log(JSON.stringify({ route, status: response.status, items: result.data?.items?.map((item) => ({
    id: item.id,
    title: item.title,
    status: item.status,
    authorName: item.authorName,
    workspaceId: item.workspaceId,
  })), error: result.error?.code }));
}
