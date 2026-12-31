import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const require = createRequire(
  "/home/floresta/src/guia-la/.worktrees/boat-prices/package.json",
);
const { chromium } = require("@playwright/test");
                
const BASE = process.argv[2] ;
const OUT = process.argv[3] ;
mkdirSync(OUT, { recursive: true });
const ROUTE_ID = "r-0123456789abcdef";
const ROUTE_FROM = "Synthetic Cotijuba pier";
const ROUTE_TO = "Synthetic Belem terminal";
const ZONE = "America/Belem";
const API = "/v1/destinations/cotijuba";
const ROUTE_PATH = `${API}/boats/routes/${ROUTE_ID}`;
const INITIAL_TTL_MS = 12_000;

                               
                             

                          
              
                 
                       
                           
                                  
 

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]         ;

function localDate(now        )         {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type                              ) =>
    parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function weekdayOf(date        )                            {
  const [year, month, day] = date.split("-").map(Number)     
           
           
           
   ;
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ;
}

function schedule(now        , fare         ) {
  const today = localDate(now);
  return {
    schedule_id: "fx-boat-price",
    operator: "Synthetic River Line",
    days: [...WEEKDAYS],
    departures: ["14:00"],
    valid_from: "2020-01-01",
    valid_until: "9999-12-31",
    validity: "current",
    exceptions: [],
    source: "Synthetic River Line timetable",
    source_url: "https://example.org/synthetic-timetable",
    checked_at: new Date(now - 86_400_000).toISOString(),
    license: "CC-BY-4.0",
    ...(fare !== undefined && {
      fares: {
        source: "Synthetic fare table",
        checkedAt: today,
        validUntil: "9999-12-31",
        rates: { weekday: fare },
      },
    }),
  };
}

function routeData(now        , fare        ) {
  const today = localDate(now);
  return {
    data_available: true         ,
    timezone: ZONE,
    local_date: today,
    route: {
      route_id: ROUTE_ID,
      route_from: ROUTE_FROM,
      route_to: ROUTE_TO,
    },
    schedules: [schedule(now, fare)],
    days: [
      {
        local_date: today,
        weekday: weekdayOf(today),
        day: "today"         ,
        exception: false,
        departures: [
          {
            schedule_id: "fx-boat-price",
            operator: "Synthetic River Line",
            local_time: "14:00",
            departs_at: new Date(now + 3_600_000).toISOString(),
            departed: false,
            fareCentavos: fare,
            fareInfo: {
              source: "Synthetic fare table",
              checkedAt: today,
              validUntil: "9999-12-31",
            },
          },
        ],
      },
    ],
  };
}

function scheduleList(now        ) {
  return {
    data_available: true         ,
    timezone: ZONE,
    local_date: localDate(now),
    routes: [
      {
        route_id: ROUTE_ID,
        route_from: ROUTE_FROM,
        route_to: ROUTE_TO,
        schedules: [schedule(now)],
      },
    ],
  };
}

function envelope(
  data         ,
  now        ,
  ttlMs               ,
  source = "seed",
) {
  return {
    data,
    meta: {
      destination: source === "build" ? null : "cotijuba",
      locale: "en",
      fallback: false,
      generated_at: new Date(now).toISOString(),
      source,
      valid_until: ttlMs === null ? null : new Date(now + ttlMs).toISOString(),
      cache: source === "build" ? "public-short" : "no-store",
    },
  };
}

function handleApi(
  failure         ,
  state                   ,
  path        ,
  response                                    ,
) {
  const now = Date.now();
  const send = (status        , body         ) => {
    response.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(JSON.stringify(body));
  };
  if (path === "/v1/meta/build") {
    send(
      200,
      envelope(
        {
          commit: "synthetic",
          builtAt: new Date(now).toISOString(),
          migrationHash: "synthetic",
        },
        now,
        null,
        "build",
      ),
    );
    return;
  }
  if (path === `${API}/boats/next`) {
    send(
      200,
      envelope(
        {
          data_available: true,
          timezone: ZONE,
          local_date: localDate(now),
          departures: [],
          next_service_date: null,
        },
        now,
        60_000,
      ),
    );
    return;
  }
  if (path === `${API}/boats/schedules`) {
    send(200, envelope(scheduleList(now), now, 60_000));
    return;
  }
  if (path === ROUTE_PATH) {
    const call = state.modes.length + 1;
    if (call === 1) {
      state.modes.push("live");
      send(200, envelope(routeData(now, 11_111), now, INITIAL_TTL_MS));
      return;
    }
    if (call === 2) {
      state.modes.push(failure);
      if (failure === "503") {
        send(503, {
          error: {
            code: "internal_error",
            reason: "synthetic",
            message: "down",
            requestId: "synthetic",
          },
        });
      }
      // A stall leaves the response open past the worker's timeout.
      return;
    }
    state.modes.push("live");
    send(200, envelope(routeData(now, 22_222), now, 60_000));
    return;
  }
  send(404, {
    error: {
      code: "not_found",
      reason: "not_found",
      message: "no route",
      requestId: "synthetic",
    },
  });
}

/** Record every route answer the page receives, and any online event. */
async function watchRouteAnswers(page      ) {
  await page.addInitScript(() => {
    const scope = window                
                       
                    
                       
                             
                                 
                                        
          
                             
     ;
    scope.__routeAnswers = [];
    scope.__onlineEvents = 0;
    window.addEventListener("online", () => {
      scope.__onlineEvents += 1;
    });
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await original(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes("/boats/routes/")) {
        const record   
                      
                         
                               
                                   
                                          
          = {
          url,
          status: response.status,
          saved: response.headers.get("X-Guia-Saved-Route"),
          hasFares: null,
          hasFareCentavos: null,
        };
        scope.__routeAnswers.push(record);
        void response
          .clone()
          .json()
          .then((body         ) => {
            const text = JSON.stringify(body);
            record.hasFares = text.includes('"fares"');
            record.hasFareCentavos = text.includes('"fareCentavos"');
          })
          .catch(() => {});
      }
      return response;
    };
  });
}

const answers = (page      ) =>
  page.evaluate(
    () =>
      (window                                                   )
        .__routeAnswers,
  );

const sleep = (ms        ) => new Promise((r) => setTimeout(r, ms));
async function until(what        , fn                        , ms        ) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn().catch(() => false)) return;
    await sleep(250);
  }
  throw new Error("timed out: " + what);
}
const browser = await chromium.launch();
const results            = [];
const commit = await (
  await fetch(BASE + "/live-commit.json", {
    headers: { "cache-control": "no-cache" },
  })
).text();
console.log("served commit:", commit.trim());
for (const [size, viewport, mobile] of [
  ["phone", { width: 390, height: 844 }, true],
  ["desktop", { width: 1280, height: 800 }, false],
]         ) {
  for (const failure of ["503", "stall"]         ) {
    const name = size + "-" + failure;
    const context = await browser.newContext({
      viewport,
      isMobile: mobile,
      hasTouch: mobile,
      serviceWorkers: "allow",
      recordVideo: { dir: OUT + "/video-" + name, size: viewport },
    });
    const state = { modes: []           };
    const fromWorker            = [];
    await context.route("**/v1/**", async (route     ) => {
      const path = new URL(route.request().url()).pathname;
      if (path === ROUTE_PATH)
        fromWorker.push(Boolean(route.request().serviceWorker?.()));
      let status = 200;
      let headers = {};
      handleApi(failure, state, path, {
        writeHead: (s        , h        ) => {
          status = s;
          headers = h;
        },
        end: (body        ) =>
          void route.fulfill({ status, headers, body }).catch(() => {}),
      }       );
    });
    const page = await context.newPage();
    const r      = { name };
    try {
      await watchRouteAnswers(page);
      await page.goto(BASE + "/en/places");
      await until(
        "worker ready",
        () =>
          page.evaluate(
            async () =>
              (await caches.match("/en/places")) !== undefined &&
              navigator.serviceWorker.controller !== null,
          ),
        60000,
      );
      await page.goto(BASE + "/en/widgets/transport");
      const host = page.getByTestId("transport-host");
      const nth = (i        , saved               ) => async () => {
        const a = (await answers(page))[i];
        return a !== undefined && a.hasFares !== null && a.saved === saved;
      };
      await until("live answer", nth(0, null), 30000);
      await page.getByTestId("tab-fares").click();
      await until(
        "old price",
        async () => (await host.innerText()).includes("111.11"),
        8000,
      );
      let navigations = 0;
      page.on("framenavigated", (f     ) => {
        if (f === page.mainFrame()) navigations++;
      });
      await page.screenshot({ path: OUT + "/" + name + "-1-price.png" });
      await until("saved answer", nth(1, "1"), 40000);
      const t = Date.now();
      await until(
        "price gone, time kept",
        async () => {
          const s = await host.innerText();
          return !s.includes("111.11") && s.includes("14:00");
        },
        8000,
      );
      await page.screenshot({ path: OUT + "/" + name + "-2-saved.png" });
      await until("new answer", nth(2, null), 45000);
      r.secondsToNewPrice = Math.round((Date.now() - t) / 1000);
      await page.getByTestId("tab-fares").click();
      await until(
        "new price",
        async () => {
          const s = await host.innerText();
          return s.includes("222.22") && !s.includes("111.11");
        },
        8000,
      );
      await page.screenshot({ path: OUT + "/" + name + "-3-new-price.png" });
      Object.assign(r, {
        ok: true,
        modes: state.modes,
        fromWorker,
        navigations,
        onlineEvents: await page.evaluate(() => (window       ).__onlineEvents),
        answers: (await answers(page)).map((a     ) => [
          a.status,
          a.saved,
          a.hasFares,
        ]),
      });
      if (navigations || r.onlineEvents) r.ok = false;
    } catch (e) {
      r.ok = false;
      r.error = String(e).slice(0, 400);
      r.modes = state.modes;
      r.answers = await answers(page).catch(() => null);
      await page
        .screenshot({ path: OUT + "/" + name + "-fail.png" })
        .catch(() => {});
    }
    await context.close();
    results.push(r);
    console.log(JSON.stringify(r));
  }
}
await browser.close();
writeFileSync(
  OUT + "/results.json",
  JSON.stringify({ base: BASE, commit, results }, null, 2),
);
