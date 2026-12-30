import { artifacts } from "@/lib";

export const dynamic = "force-dynamic";

const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export default async function HomePage() {
  const files = await artifacts();
  const release = files.find((f) => f.name === "TikTokGrab-v2-release.apk");
  const others = files.filter((f) => f !== release);
  return (
    <main className="mx-auto max-w-2xl space-y-8 px-5 py-12">
      <header>
        <h1 className="text-3xl font-bold">TikTok Grab v2</h1>
        <p className="mt-2 text-slate-400">Media downloader and offline library for Android 10 and newer. Package com.rejwane.tiktokgrab.v2, installs alongside the old app.</p>
      </header>

      {release ? (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <a href={`/download/${release.name}`} className="block rounded-xl bg-rose-600 px-5 py-4 text-center text-lg font-semibold hover:bg-rose-500">
            Download signed APK ({size(release.size)})
          </a>
          <p className="mt-3 break-all text-xs text-slate-500">SHA-256 {release.sha256}</p>
          <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-slate-300">
            <li>Open this page on your phone and download the APK.</li>
            <li>Tap the file and allow your browser to install unknown apps.</li>
            <li>In the app, open Settings → Import old TikTokGrab library and choose Download/TikTokGrab.</li>
          </ol>
        </section>
      ) : (
        <p>No release APK is available.</p>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold">Other files and documentation</h2>
        <ul className="divide-y divide-slate-800 rounded-2xl border border-slate-800">
          {others.map((f) => (
            <li key={f.name}>
              <a href={`/download/${f.name}`} className="flex justify-between gap-4 p-4 hover:bg-slate-900">
                <span className="break-all">{f.name}</span>
                <span className="shrink-0 text-slate-500">{size(f.size)}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-sm text-amber-300">
        Read RELEASE_NOTES.md first: the old project files were not available, so the old-library import is built from your description and still needs checking on your phone.
      </p>
    </main>
  );
}
