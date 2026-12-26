import type { PluralForms } from '../index.ts';

/**
 * Polish: what surrounds every page (the top bar, quick open, the bell, the display and filter
 * menus) and the pages outside a project: signing in, the projects, a new one, the profile.
 */
export const texts: Record<string, string> = {
  // Top bar
  'Your profile and picture': 'Twój profil i zdjęcie',
  'Switch persona': 'Zmień personę',
  'Sign out': 'Wyloguj się',
  Method: 'Metoda',
  Contents: 'Spis treści',
  'Back to top': 'Wróć na początek',
  'How GameWeld works: the method': 'Jak działa GameWeld: metoda',
  'How GameWeld works': 'Jak działa GameWeld',
  'Could not load the method.': 'Nie udało się wczytać opisu metody.',
  'Source code on GitHub': 'Kod źródłowy na GitHubie',
  'GameWeld is open source.': 'GameWeld jest otwartym oprogramowaniem.',

  // Signing in
  'This address belongs to a different account. Use the original account or contact the instance administrator.':
    'Ten adres należy do innego konta. Użyj pierwotnego konta lub skontaktuj się z administratorem instancji.',
  'To confirm this mailbox, ask the instance administrator to send a new code to your address. Enter it below and sign in again.':
    'Poproś administratora instancji o wysłanie nowego kodu na Twój adres e-mail. Wpisz go poniżej i zaloguj się ponownie.',
  'I have a mailbox confirmation code': 'Mam kod potwierdzający adres e-mail',
  'Mailbox confirmation code': 'Kod potwierdzający adres e-mail',
  'Confirm and sign in with Google': 'Potwierdź i zaloguj się przez Google',
  'Could not start sign-in. Check the code and try again.':
    'Nie udało się rozpocząć logowania. Sprawdź kod i spróbuj ponownie.',
  'Sign-in failed': 'Logowanie nie powiodło się',
  'Could not reach GameWeld.': 'Nie udało się połączyć z GameWeld.',
  'Production Management System': 'System zarządzania produkcją',
  'Sign in as': 'Zaloguj się jako',
  'Mock sign-in is enabled for local development. Pick a persona.':
    'Logowanie próbne jest włączone na potrzeby lokalnego rozwoju. Wybierz personę.',
  'Try the demo': 'Wypróbuj demo',
  'Choose a role. The demo is public, so keep private information out of it.':
    'Wybierz rolę. Demo jest publiczne, więc nie wpisuj prywatnych danych.',
  'Team access': 'Dostęp dla zespołu',
  'Choose the Google account that received your GameWeld invitation.':
    'Wybierz konto Google z adresem, na który wysłano zaproszenie do GameWeld.',
  'Sign in with {provider}': 'Zaloguj się przez {provider}',
  'GameWeld is by invitation. Use the address you were invited with.':
    'Do GameWeld wchodzi się na zaproszenie. Użyj adresu, na który przyszło zaproszenie.',
  '{email} has not been invited. Ask a Game Director of your project to invite this address, or sign in with the account that was invited.':
    'Adres {email} nie ma zaproszenia. Poproś Dyrektora gry swojego projektu o zaproszenie tego adresu albo zaloguj się kontem, które zaproszono.',
  'This account has not been invited. Ask a Game Director of your project to invite you.':
    'To konto nie ma zaproszenia. Poproś Dyrektora gry swojego projektu o zaproszenie.',
  'Your provider has not verified this account’s e-mail address, so it cannot be matched to an invitation.':
    'Dostawca logowania nie potwierdził adresu e-mail tego konta, więc nie można go dopasować do zaproszenia.',
  'The sign-in took too long or was started in another browser. Please try again.':
    'Logowanie trwało zbyt długo albo rozpoczęto je w innej przeglądarce. Spróbuj ponownie.',
  'The sign-in provider cannot be reached right now. Please try again in a moment.':
    'Dostawca logowania jest teraz nieosiągalny. Spróbuj ponownie za chwilę.',
  'No sign-in provider is configured for this instance.':
    'W tej instancji nie skonfigurowano żadnego sposobu logowania.',
  'Demo data resets every {count} {hours}. The next reset is on <1>{time}</1>.':
    'Dane demo są przywracane co {count} {hours}. Kolejny reset nastąpi <1>{time}</1>.',

  // Projects
  Projects: 'Projekty',
  'Archived projects': 'Zarchiwizowane projekty',
  'Show active': 'Pokaż aktywne',
  'Show archived': 'Pokaż zarchiwizowane',
  'New project': 'Nowy projekt',
  'No archived projects.': 'Brak zarchiwizowanych projektów.',
  'You are not a member of any project yet. Create one to become its Game Director.':
    'Nie należysz jeszcze do żadnego projektu. Utwórz projekt, aby zostać jego Dyrektorem gry.',
  'You are not a member of any project yet. Your Game Director adds you to your team’s project.':
    'Nie należysz jeszcze do żadnego projektu. Do projektu zespołu dodaje cię jego Dyrektor gry.',
  'Your roles:': 'Twoje role',
  'scope limit': 'Limit zakresu',
  'Done restricted to Testers': '„Gotowe” tylko dla Testerów',

  'Admin access: you are not a member': 'Dostęp administratora: nie jesteś członkiem',

  // Administration
  Administration: 'Administracja',
  Invite: 'Zaproś',
  'Invite a person': 'Zaproś osobę',
  Role: 'Rola',
  'GameWeld doesn’t send email. Ask the person to sign in with this Google account.':
    'GameWeld nie wysyła e-maili. Poproś zaproszoną osobę, by przy logowaniu użyła tego konta Google.',
  Permissions: 'Uprawnienia',
  'Manages all projects, including those they haven’t joined.':
    'Zarządza wszystkimi projektami, również tymi, do których nie należy.',
  'Can create and lead projects.': 'Może tworzyć i prowadzić projekty.',
  'Has read-only access to selected projects.':
    'Ma dostęp tylko do odczytu w wybranych projektach.',
  'Demo accounts are hidden.': 'Lista pomija konta demonstracyjne.',
  'Access to': 'Zakres dostępu',
  'GameWeld account': 'Konto GameWeld',
  'Projects to observe': 'Projekty do obserwowania',
  'There are no team projects yet.': 'Nie ma jeszcze projektów zespołów.',
  'Stop {name} observing {project}': 'Zakończ obserwowanie projektu {project} przez: {name}',
  'Left alone, as they were already there: {projects}.':
    'Bez zmian, bo ta osoba już tam była: {projects}.',
  'Nothing to do: {email} was already there.': 'Nic do zrobienia: {email} już tam jest.',
  People: 'Osoby',
  Person: 'Osoba',
  Admin: 'Administrator',
  'Create projects': 'Tworzenie projektów',
  '{name} is admin': '{name} jest administratorem',
  '{name} may create projects': '{name} może tworzyć projekty',
  '{email} has it now.': '{email} ma to już teraz.',
  '{email} is invited. GameWeld sends no e-mail: tell them to sign in at {address} with that Google account.':
    'Zaproszono {email}. GameWeld nie wysyła e-maili: poproś tę osobę o zalogowanie się na {address} tym kontem Google.',

  // A new project
  'Could not create the project': 'Nie udało się utworzyć projektu',
  'Project details': 'Dane projektu',
  'Project name': 'Nazwa projektu',
  'e.g. Northern Trail': 'Np. Północny szlak',
  'Briefly describe the game and the goal of the project.': 'Krótko opisz grę i cel projektu.',
  'Workboard settings': 'Ustawienia Tablicy',
  'You can change these settings later.': 'Te ustawienia możesz zmienić później.',
  'Leave this blank to lead the project. If you enter an address, we’ll add or invite that person and you won’t join the project.':
    'Zostaw pole puste, aby prowadzić projekt. Jeśli podasz adres, dodamy lub zaprosimy tę osobę, a Ty nie dołączysz do projektu.',
  'This is a demo project. The next demo reset will remove it.':
    'To projekt demonstracyjny. Zostanie usunięty przy następnym resecie demo.',
  'Game Director’s email': 'E-mail Dyrektora gry',
  'The draft doesn’t include the director’s email address.':
    'Szkic nie zawiera adresu e-mail dyrektora.',
  '{project} is created, with {email} as its Game Director.':
    'Utworzono projekt {project}; jego Dyrektorem gry jest {email}.',
  'Workboard scope limit': 'Limit zakresu Tablicy',
  "Maximum number of backlog items included in the active Workboard's scope.":
    'Maksymalna liczba elementów Backlogu w zakresie aktywnej Tablicy.',
  'Create project': 'Utwórz projekt',

  // The profile
  'Your profile': 'Twój profil',
  'Close profile': 'Zamknij profil',
  'Profile picture': 'Zdjęcie profilowe',
  'Your picture or initials appear in the top bar and on task cards.':
    'Na pasku i kartach zadań widać Twoje zdjęcie lub inicjały.',
  'Choose a PNG, JPEG, GIF, or WebP picture.': 'Wybierz obraz PNG, JPEG, GIF lub WebP.',
  'Picture saved.': 'Zapisano zdjęcie.',
  'Picture removed; your initials are shown instead.':
    'Usunięto zdjęcie; zamiast niego widać Twoje inicjały.',
  'Upload a new picture': 'Prześlij nowe zdjęcie',
  'Upload a picture': 'Prześlij zdjęcie',
  'Change the circle': 'Zmień kadr',
  'Remove picture': 'Usuń zdjęcie',
  'Automatic (browser language)': 'Automatycznie (język przeglądarki)',
  'App language': 'Język aplikacji',
  'Auto follows your browser language and clears your saved choice.':
    'Auto przywraca język przeglądarki i usuwa zapisany wybór.',

  // API tokens, in the profile
  'API tokens': 'Tokeny API',
  'A token lets scripts and AI assistants use the <1>API</1> on your behalf.':
    'Token umożliwia skryptom i asystentom AI korzystanie z <1>API</1> w Twoim imieniu.',
  'Protect your token like a password. Anyone who has it can use the permissions you grant.':
    'Chroń token jak hasło. Każdy, kto go ma, może użyć nadanych mu uprawnień.',
  'Your new token “{name}”. Copy it now: it is not shown again.':
    'Twój nowy token „{name}”. Skopiuj go teraz: nie zostanie pokazany ponownie.',
  'To use it from Claude Code, run this in a terminal:':
    'Aby używać go w Claude Code, uruchom to w terminalu:',
  'Then, in Claude Code, add the GameWeld skill:': 'Następnie dodaj w Claude Code skill GameWeld:',
  Copy: 'Kopiuj',
  Copied: 'Skopiowano',
  'Your tokens': 'Twoje tokeny',
  'Read only': 'Tylko odczyt',
  'Read and write': 'Odczyt i zapis',
  'Made {date}': 'Utworzono {date}',
  'last used {date}': 'Ostatnie użycie {date}',
  'never used': 'jeszcze nieużyty',
  Revoke: 'Unieważnij',
  'Revoke {name}': 'Unieważnij „{name}”',
  'Token name': 'Nazwa tokenu',
  'e.g. project report': 'Np. raport z projektu',
  Access: 'Dostęp',
  'Make a token': 'Utwórz token',
  // A change made through a token, in the history and the bell.
  'via {token}': 'przez {token}',

  // Cropping the picture
  'This picture could not be shown. Try another file.':
    'Nie udało się pokazać tego obrazu. Spróbuj użyć innego pliku.',
  'Choose the part of the picture inside the circle: drag the picture or use the arrow keys; plus and minus zoom.':
    'Wybierz część obrazu wewnątrz okręgu: przeciągnij obraz lub użyj klawiszy strzałek; plus i minus zmieniają powiększenie.',
  Zoom: 'Powiększenie',
  'Save picture': 'Zapisz zdjęcie',

  // A project's page
  'Project not found, or you are not a member.':
    'Nie znaleziono projektu albo do niego nie należysz.',
  'Could not load the project': 'Nie udało się wczytać projektu',
  'Could not load the projects': 'Nie udało się wczytać projektów',
  'Project settings': 'Ustawienia projektu',
  'Project sections': 'Sekcje projektu',

  // Quick open
  'Quick open': 'Szybkie otwieranie',
  'Quick open ({shortcut})': 'Szybkie otwieranie ({shortcut})',
  'Search tasks, items, views and projects…': 'Szukaj zadań, elementów, widoków i projektów…',
  Search: 'Szukaj',
  'Search GameWeld…': 'Szukaj w GameWeld…',
  Clear: 'Wyczyść',
  Select: 'Wybierz',
  'Open [action]': 'Otwórz',
  'Searching…': 'Wyszukiwanie…',
  'Could not search the project.': 'Nie udało się przeszukać projektu.',
  'No results for “{query}”': 'Brak wyników dla „{query}”',
  'Check the spelling or try a shorter search.': 'Sprawdź pisownię lub wpisz krótszą frazę.',
  'Find a project…': 'Znajdź projekt…',
  Results: 'Wyniki',
  Tasks: 'Zadania',
  'Backlog items': 'Elementy backlogu',
  'Go to': 'Przejdź do',
  'All projects': 'Wszystkie projekty',

  // The bell. In a sentence, <1> is who did it and <2> the task or item; the present tense
  // keeps the verbs free of the person's gender.
  Notifications: 'Powiadomienia',
  'Notifications: {waiting} waiting for you, {unread} unread':
    'Powiadomienia: czekające na Ciebie: {waiting}, nieprzeczytane: {unread}',
  'Waiting for you': 'Czeka na Ciebie',
  'Mark all read': 'Oznacz wszystkie jako przeczytane',
  Activity: 'Aktywność',
  'All read': 'Wszystko przeczytane',
  'No notifications yet': 'Brak powiadomień',
  'New assignments, comments and decisions about your requests will appear here.':
    'Tutaj zobaczysz nowe zadania, komentarze i decyzje dotyczące Twoich próśb.',
  '<1>{who}</1> asks to add “<2>{task}</2>” to the Workboard':
    '<1>{who}</1> prosi o dodanie zadania „<2>{task}</2>” do Tablicy',
  '<2>{item}</2> is ready for review': '<2>{item}</2> czeka na przegląd',
  'a task': 'zadanie',
  'an item': 'element',
  '<1>{who}</1> assigned <2>{task}</2> to you':
    '<1>{who}</1> przypisuje Ci zadanie „<2>{task}</2>”',
  '<1>{who}</1> took <2>{task}</2> off your hands': '<1>{who}</1> zdejmuje z Ciebie <2>{task}</2>',
  '<1>{who}</1> commented on <2>{subject}</2>': '<1>{who}</1> komentuje „<2>{subject}</2>”',
  '<1>{who}</1> flagged <2>{task}</2> as blocked':
    '<1>{who}</1> oznacza <2>{task}</2> jako zablokowane',
  '<1>{who}</1> mentioned you on <2>{subject}</2>':
    '<1>{who}</1> wspomina o Tobie w „<2>{subject}</2>”',
  'Your request to place <2>{task}</2> was approved':
    'Zatwierdzono Twoją prośbę o dodanie zadania „<2>{task}</2>” do Tablicy',
  'Your request to place <2>{task}</2> was rejected':
    'Odrzucono Twoją prośbę o dodanie zadania „<2>{task}</2>” do Tablicy',
  '<1>{who}</1> accepted <2>{item}</2>': '<1>{who}</1> akceptuje „<2>{item}</2>”',
  '<1>{who}</1> sent <2>{item}</2> back from review':
    '<1>{who}</1> odsyła <2>{item}</2> z przeglądu',
  '“{detail}”': '„{detail}”',
  unread: 'nieprzeczytane',
  'just now': 'przed chwilą',
  '{n} min ago': '{n} min temu',
  '{n} h ago': '{n} godz. temu',

  // Display options
  'Display options': 'Opcje wyświetlania',
  Display: 'Widok',
  'Collapse empty columns': 'Zwijaj puste kolumny',
  'Small cover images': 'Małe okładki',
  'Center columns': 'Wyśrodkuj kolumny',
  'Center cards': 'Wyśrodkuj karty',
  'Keep just a narrow strip with the name.': 'Zostaw tylko wąski pasek z nazwą.',
  'Show a thumbnail beside the card title.': 'Pokaż miniaturę obok tytułu karty.',
  'Split extra space evenly on both sides.': 'Rozłóż wolne miejsce po obu stronach.',
  'Done column': 'Kolumna „Gotowe”',
  'Date range for accepted items': 'Zakres według daty akceptacji',
  '30 days': '30 dni',
  '90 days': '90 dni',
  'All time': 'Bez limitu',
  'Settings are saved in this browser.': 'Ustawienia zapisują się w tej przeglądarce.',

  // Search and filters of cards
  'Search titles…': 'Szukaj w tytułach…',
  'Search titles': 'Szukaj w tytułach',
  'Close search': 'Zamknij wyszukiwanie',
  Filters: 'Filtry',
  Anyone: 'Dowolna osoba',
  Type: 'Typ',
  'Any type': 'Dowolny typ',
  Label: 'Etykieta',
  'Any label': 'Dowolna etykieta',
  'Backlog item': 'Element backlogu',
  'Any item': 'Dowolny element',
  'Blocked only': 'Tylko zablokowane',
  'Out of scope only': 'Tylko poza zakresem',
  'Only you see these filters. Reloading the page clears them.':
    'Filtry widzisz tylko Ty. Odświeżenie strony przywróci widok bez filtrów.',
  // The noun comes from the page in English ("items", "tasks"); the count says enough.
  'Showing {shown} of {total} {noun}. Reordering is off while filtering.':
    'Widoczne: {shown} z {total}. Podczas filtrowania nie można zmieniać kolejności.',
  'Clear filters': 'Wyczyść filtry',
};

export const plurals: Record<string, PluralForms> = {
  new: ['nowe', 'nowe', 'nowych'],
  hour: ['godzinę', 'godziny', 'godzin'],
};
