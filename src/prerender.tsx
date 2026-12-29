import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { HyperspaceProvider } from "@/components/hyperspace";
import { DocPage } from "@/docs/doc-page";
import { fetchPastJumpers } from "@/landing/jumpers";
import { LandingPage } from "@/landing/landing";
import { CREW_COHORT, fetchMentors } from "@/landing/people";
import guide from "../docs/incorporation-guide.md?raw";
import policy from "../docs/privacy-policy.md?raw";
import terms from "../docs/terms-of-use.md?raw";

/*
 * Build-time HTML for each page (scripts/prerender.mjs puts it in #root), so search engines and link
 * previews that don't run JavaScript still read the page. In the browser the entries render with
 * createRoot as before, replacing this HTML while the preloader is still up.
 * The past jumpers and the pit crew are fetched now, so their names are in the HTML too.
 */
export async function renderPages(): Promise<Record<string, string>> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await Promise.all([
    queryClient.prefetchQuery({ queryKey: ["public", "past-jumpers"], queryFn: fetchPastJumpers }),
    queryClient.prefetchQuery({ queryKey: ["public", "mentors", CREW_COHORT], queryFn: fetchMentors }),
  ]);
  return {
    index: renderToString(
      <QueryClientProvider client={queryClient}>
        <HyperspaceProvider>
          <LandingPage />
        </HyperspaceProvider>
      </QueryClientProvider>,
    ),
    privacy: renderToString(<DocPage title="privacy policy" markdown={policy} />),
    terms: renderToString(<DocPage title="terms of use" markdown={terms} />),
    "incorporation-guide": renderToString(<DocPage title="incorporation guide" markdown={guide} wide />),
  };
}
