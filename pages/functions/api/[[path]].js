export async function onRequest(context) {
  return context.env.MONITOR_WORKER.fetch(context.request);
}
