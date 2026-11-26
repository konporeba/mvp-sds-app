import type { UserRole } from "@/types";

// The first-sign-in guide. A welcome card the first time someone signs in, then a short tour the
// first time each main screen is opened; the "?" in the page header replays a screen's tour.
// Tour.astro runs them with driver.js. A step points at a `data-tour` mark; one whose mark is
// missing or hidden at this screen size (the sidebar on a phone, a list that is still empty) is
// left out. Finished tours are kept per user in public.user_tours under their TourKey.

export const TOUR_KEYS = [
  "welcome",
  "dashboard",
  "admin-dashboard",
  "workshop",
  "workshops",
  "locations",
  "calendar",
  "account",
  "admin-participants",
  "admin-groups",
  "admin-rooms",
  "admin-schedule",
  "admin-calendar",
  "admin-attendance",
  "admin-accounts",
] as const;

export type TourKey = (typeof TOUR_KEYS)[number];

export interface TourStep {
  /** The `data-tour` value of the element to point at; none for a card in the middle of the screen. */
  target?: string;
  title: string;
  /** Trusted HTML: <strong> for names of buttons and screens. */
  text: string;
  side?: "top" | "right" | "bottom" | "left";
}

const ADMIN_PAGES: Record<string, TourKey> = {
  "/admin/participants": "admin-participants",
  "/admin/groups": "admin-groups",
  "/admin/rooms": "admin-rooms",
  "/admin/schedule": "admin-schedule",
  "/admin/calendar": "admin-calendar",
  "/admin/attendance": "admin-attendance",
  "/admin/accounts": "admin-accounts",
};

/** The tour of the screen at `pathname`, or null when the screen has none. */
export function tourForPath(pathname: string, role: UserRole): TourKey | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/dashboard") return role === "admin" ? "admin-dashboard" : "dashboard";
  if (path === "/workshop") return "workshops";
  if (/^\/workshop\/[^/]+$/.test(path)) return "workshop";
  if (path === "/participants") return "locations";
  if (path === "/calendar") return "calendar";
  if (path === "/account") return "account";
  return role === "admin" ? (ADMIN_PAGES[path] ?? null) : null;
}

/** Every tour a role can meet: "Pomiń przewodnik" marks them all as finished. */
export function toursFor(role: UserRole): TourKey[] {
  const caregiver: TourKey[] = ["welcome", "dashboard", "workshops", "workshop", "locations", "calendar", "account"];
  if (role === "caregiver") return caregiver;
  return [
    "welcome",
    "admin-dashboard",
    "workshop",
    "workshops",
    "locations",
    "calendar",
    "account",
    ...Object.values(ADMIN_PAGES),
  ];
}

const shared = {
  help: {
    target: "help",
    title: "Przewodnik zawsze pod ręką",
    text: "Ten przycisk pokazuje wskazówki do ekranu, na którym jesteś. Wróć do niego, kiedy tylko chcesz.",
  },
  account: {
    target: "account",
    title: "Moje konto",
    text: "Tu zmienisz swoje imię i nazwisko oraz hasło. Na telefonie tu też się wylogujesz.",
  },
} satisfies Record<string, TourStep>;

/** The welcome card and the parts of the frame every screen shares. */
export function welcomeSteps(role: UserRole): TourStep[] {
  if (role === "admin") {
    return [
      {
        title: "Witaj w aplikacji ŚDS!",
        text: "Prowadzisz tu całą placówkę: pracownie, grupy, plan zajęć, uczestników, kalendarz i konta opiekunów. Pokażę Ci, gdzie co jest — to zajmie chwilę.",
      },
      {
        target: "nav",
        title: "Menu",
        text: "Na górze codzienne ekrany: <strong>Pulpit</strong>, <strong>Obecność</strong> i <strong>Kalendarz</strong>. Niżej <strong>Administracja</strong>: uczestnicy, grupy, pracownie, plan zajęć, frekwencja i konta. Na telefonie część z nich jest pod <strong>Więcej</strong>.",
      },
      shared.help,
      shared.account,
    ];
  }
  return [
    {
      title: "Witaj w aplikacji ŚDS!",
      text: "Zaznaczysz tu obecność uczestników w swojej pracowni, sprawdzisz, gdzie kto jest, i zobaczysz kalendarz placówki. Pokażę Ci najważniejsze miejsca — to zajmie chwilę.",
    },
    {
      target: "nav",
      title: "Menu",
      text: "<strong>Pracownia</strong> — obecność w Twojej pracowni. <strong>Uczestnicy</strong> — gdzie kto jest. <strong>Kalendarz</strong> — wydarzenia placówki; kropka oznacza nowe. Na telefonie menu jest na dole ekranu.",
    },
    shared.help,
    shared.account,
  ];
}

export const TOURS: Record<Exclude<TourKey, "welcome">, TourStep[]> = {
  dashboard: [
    {
      target: "new-events",
      title: "Kalendarz w skrócie",
      text: "Nowe wydarzenia od Twojej ostatniej wizyty i to, co najbliżej. Całość znajdziesz w zakładce <strong>Kalendarz</strong>.",
    },
  ],
  "admin-dashboard": [
    {
      target: "setup-checklist",
      title: "Pierwsze kroki",
      text: "Ustaw placówkę w tej kolejności: pracownie, grupy, plan zajęć, uczestnicy, konta opiekunów. Każdy punkt odhacza się sam, gdy dodasz dane, a lista znika, gdy wszystko jest gotowe.",
    },
    {
      target: "pulpit-stats",
      title: "Dziś w liczbach",
      text: "Ilu uczestników jest dziś obecnych, nieobecnych, czeka na sprawdzenie i jest poza swoją pracownią (u specjalisty, w innej sali, poza ŚDS). Liczby zmieniają się na bieżąco.",
    },
    {
      target: "pulpit-attention",
      title: "Wymaga uwagi",
      text: "Zbliżające się i minione terminy decyzji i ocen planu oraz inne sprawy do załatwienia. Przycisk przy każdej pozycji prowadzi tam, gdzie to naprawisz.",
    },
    {
      target: "pulpit-workshops",
      title: "Dziś w pracowniach",
      text: "Każda pracownia: kto ją prowadzi i ilu uczestników już oznaczono.",
    },
    {
      target: "pulpit-calendar",
      title: "Kalendarz",
      text: "Najbliższe dni. <strong>+</strong> przy dniu od razu dodaje wydarzenie.",
    },
    {
      target: "rotation-week",
      title: "Tydzień rotacji",
      text: "Bieżący tydzień planu zajęć zmienia się sam w każdy poniedziałek. Kliknij, żeby otworzyć plan.",
    },
  ],
  workshop: [
    {
      target: "workshop-summary",
      title: "Pracownia dziś",
      text: "Licznik pokazuje, ilu uczestników jest obecnych. Pod nim: nieobecni, przeniesieni i do sprawdzenia.",
    },
    {
      target: "workshop-switcher",
      title: "Inna pracownia",
      text: "Gdy kogoś zastępujesz, wybierz tu inną pracownię.",
    },
    {
      target: "mark-remaining",
      title: "Pozostali obecni",
      text: "Gdy oznaczysz nieobecnych, ten przycisk zaznaczy wszystkich pozostałych jako obecnych. Każde zaznaczenie można potem zmienić.",
    },
    {
      target: "attendance-row",
      title: "Uczestnik",
      text: "Każdy uczestnik ma swój wiersz. <strong>Do sprawdzenia</strong> znaczy, że nikt go dziś jeszcze nie oznaczył.",
    },
    {
      target: "attendance-toggles",
      title: "Obecny czy nieobecny",
      text: "<strong>✓</strong> — obecny (stuknij jeszcze raz, żeby cofnąć). <strong>✕</strong> — nieobecny: wybierz rodzaj nieobecności (chorobowe, usprawiedliwione, inne); tam też zmienisz rodzaj albo usuniesz nieobecność. Bez internetu zaznaczenia czekają na urządzeniu i wysyłają się same, gdy połączenie wróci.",
    },
    {
      target: "move",
      title: "Do specjalisty, innej pracowni lub poza ŚDS",
      text: "<strong>Przenieś</strong> wysyła uczestnika do specjalisty, innej pracowni albo na zajęcia poza ŚDS. Gdy wróci, stuknij <strong>Wrócił</strong>. Obecność zostaje zapisana w jego pracowni.",
    },
  ],
  workshops: [
    {
      target: "day-plan",
      title: "Plan dnia",
      text: "Co trwa teraz i co zaczyna się następnie. Rozwiń <strong>Cały dzień</strong>, żeby zobaczyć wszystkie godziny.",
    },
    {
      target: "attendance-check",
      title: "Sprawdzenie obecności",
      text: "Rano stuknij <strong>Sprawdź obecność</strong> i zaznacz wszystkich w sali ogólnej. Zaznaczenie trafia do pracowni uczestnika, więc wystarczy raz dziennie.",
    },
    {
      target: "workshop-list",
      title: "Pracownie",
      text: "W ciągu dnia wejdź do pracowni, żeby sprawdzić, kto w niej jest i czy ktoś się nie przeniósł. <strong>Do sprawdzenia</strong> znaczy, że ktoś nie ma jeszcze zaznaczenia.",
    },
  ],
  locations: [
    {
      target: "location-filter",
      title: "Pokoje",
      text: "Pokaż wszystkich albo tylko uczestników z jednego pokoju.",
    },
    {
      target: "location-list",
      title: "Gdzie kto jest",
      text: "Gdzie jest teraz każdy uczestnik. Lista odświeża się sama, gdy ktoś zaznaczy obecność albo przeniesie uczestnika.",
    },
  ],
  calendar: [
    {
      target: "calendar-week",
      title: "Ten tydzień",
      text: "Kropka pod dniem oznacza, że coś jest zaplanowane.",
    },
    {
      target: "calendar-agenda",
      title: "Wydarzenia",
      text: "Najbliższe wydarzenia placówki. Nowe są wyróżnione, a o każdym nowym dostaniesz też e-mail.",
    },
  ],
  account: [
    {
      target: "account-name",
      title: "Imię i nazwisko",
      text: "Tak inni zobaczą Cię w aplikacji zamiast adresu e-mail.",
    },
    {
      target: "account-password",
      title: "Hasło",
      text: "Zmień hasło otrzymane e-mailem na własne. Potrzebne będzie obecne hasło.",
    },
    {
      target: "tour-reset",
      title: "Przewodnik od nowa",
      text: "Chcesz jeszcze raz zobaczyć wszystkie wskazówki? Kliknij tutaj.",
    },
  ],
  "admin-participants": [
    {
      target: "participants-add",
      title: "Nowy uczestnik",
      text: "Wpisz imię, nazwisko, grupę oraz daty decyzji i oceny planu.",
    },
    {
      target: "participants-list",
      title: "Lista uczestników",
      text: "Kliknij uczestnika, żeby zmienić dane lub daty. Miesiąc i tydzień przed terminem dostaniesz przypomnienie e-mailem, a termin pojawi się w <strong>Wymaga uwagi</strong> na Pulpicie.",
    },
    {
      target: "participants-tabs",
      title: "Archiwum",
      text: "Uczestnicy, którzy odeszli, trafiają do archiwum. Stamtąd możesz ich przywrócić.",
    },
  ],
  "admin-groups": [
    {
      target: "groups-add",
      title: "Nowa grupa",
      text: "Grupa to uczestnicy, którzy razem przechodzą przez pracownie, np. 1A.",
    },
    {
      target: "groups-list",
      title: "Grupy",
      text: "Wszystkie grupy placówki. Uczestnika przypisujesz do grupy na jego karcie.",
    },
  ],
  "admin-rooms": [
    {
      target: "rooms-add",
      title: "Pracownie i specjaliści",
      text: "Dodaj pracownię (trafi do planu zajęć), pokój specjalisty, np. psychologa, do którego uczestnicy idą na chwilę, albo zajęcia poza ŚDS, np. basen: przeniesieni tam uczestnicy mają własną listę obecności.",
    },
    {
      target: "rooms-list",
      title: "Lista",
      text: "Kliknij pracownię, żeby zmienić jej nazwę albo ją zarchiwizować.",
    },
  ],
  "admin-schedule": [
    {
      target: "schedule-week",
      title: "Bieżący tydzień",
      text: "Liczy się sam w każdy poniedziałek. Popraw go tylko wtedy, gdy rotacja się przesunęła, np. po przerwie.",
    },
    {
      target: "schedule-groups",
      title: "Krok 1: grupy",
      text: "Grupy, które przechodzą przez pracownie. Dodasz je w <strong>Zarządzaj grupami</strong>.",
    },
    {
      target: "schedule-workshops",
      title: "Krok 2: pracownie",
      text: "Zaznacz pracownie, przez które przechodzą grupy, i ustaw strzałkami ich kolejność.",
    },
    {
      target: "schedule-autofill",
      title: "Wypełnij automatycznie",
      text: "Układa plan tak, że co tydzień każda grupa przechodzi do następnej pracowni. Potem popraw pojedyncze komórki.",
    },
    {
      target: "schedule-grid",
      title: "Krok 3: plan",
      text: "W każdej komórce grupa, która cały tydzień spędza w tej pracowni. Na koniec kliknij <strong>Zapisz plan</strong>.",
    },
    {
      target: "schedule-hours",
      title: "Krok 4: godziny zajęć",
      text: "Kiedy zaczynają się zajęcia w każdym dniu: dla wszystkich pracowni, jednej sali albo całej placówki. Zaznacz kilka dni, żeby dodać je naraz, albo skopiuj cały dzień na inne dni.",
    },
  ],
  "admin-calendar": [
    {
      target: "calendar-month",
      title: "Miesiąc",
      text: "Kliknij dzień, żeby zobaczyć jego wydarzenia.",
    },
    {
      target: "calendar-day",
      title: "Wybrany dzień",
      text: "Wydarzenia tego dnia. Ołówkiem je edytujesz.",
    },
    {
      target: "calendar-add",
      title: "Nowe wydarzenie",
      text: "Po zapisaniu wszyscy pracownicy dostaną e-mail, a w aplikacji zobaczą wydarzenie jako nowe.",
    },
  ],
  "admin-attendance": [
    {
      target: "attendance-month",
      title: "Miesiąc",
      text: "Strzałkami przełączasz miesiące.",
    },
    {
      target: "attendance-group",
      title: "Zestawienie",
      text: "Dni obecności i nieobecności każdego uczestnika w tym miesiącu, liczone w jego pracowni.",
    },
  ],
  "admin-accounts": [
    {
      target: "accounts-add",
      title: "Nowe konto",
      text: "Załóż konto opiekuna. Hasło wyślemy na podany adres e-mail — nikt nie zarejestruje się sam.",
    },
    {
      target: "accounts-list",
      title: "Konta",
      text: "Kliknij konto, żeby zmienić pracownię, zresetować hasło albo usunąć konto.",
    },
  ],
};
