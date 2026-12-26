import type { PluralForms } from '../index.ts';

export const texts: Record<string, string> = {
  // The heading of the section, where common's „Archiwizuj” is the button.
  'Archive [heading]': 'Archiwizacja',
  // Settings form
  General: 'Ogólne',
  'Only a Game Director can change settings.': 'Tylko Dyrektor gry może zmieniać ustawienia.',
  'Workboard scope limit': 'Limit zakresu Tablicy',
  'Restrict moving tasks into Done to Testers':
    'Tylko testerzy mogą przenosić zadania do kolumny „Gotowe”.',
  'Save settings': 'Zapisz ustawienia',
  'Settings saved.': 'Ustawienia zapisano.',
  'Could not save': 'Nie udało się zapisać',

  // Members
  Team: 'Zespół',
  You: 'Ty',
  'Item approval': 'Akceptacja elementów',
  'May accept items': 'Może akceptować elementy',
  '(you)': '(ty)',
  '{name} is {role}': '{name} – rola: {role}',
  '{name} may accept items': '{name} może akceptować elementy',
  'Game Directors always may accept': 'Dyrektorzy gry zawsze mogą akceptować',
  'Remove {name}': 'Usuń: {name}',
  'A member needs at least one role. Remove the member instead.':
    'Członek projektu musi mieć co najmniej jedną rolę. Zamiast tego usuń tę osobę.',
  'Could not update the member': 'Nie udało się zaktualizować członka projektu',
  'Could not remove the member': 'Nie udało się usunąć członka projektu',

  // Adding a member
  'Add member': 'Dodaj osobę',
  Email: 'E-mail',
  'name@example.com': 'imie@example.com',
  'A Google account is required. For mailboxes outside Gmail or Google Workspace, ask the instance administrator to send a confirmation code.':
    'Wymagane jest konto Google. Jeśli poczta działa poza Gmailem lub Google Workspace, poproś administratora o wysłanie kodu potwierdzającego.',
  '{email} is invited. GameWeld sends no e-mail: tell them to sign in at {address} with that address.':
    'Zaproszono {email}. GameWeld nie wysyła e-maili: przekaż tej osobie, żeby zalogowała się na {address} tym adresem.',

  // Invitations
  'Pending invitations': 'Oczekujące zaproszenia',
  'Invited by': 'Zaprasza',
  'Cancel invitation': 'Anuluj zaproszenie',
  'Cancel the invitation for {email}': 'Anuluj zaproszenie dla: {email}',
  'Could not cancel the invitation': 'Nie udało się anulować zaproszenia',
  Roles: 'Role',
  'Could not add the member': 'Nie udało się dodać członka projektu',

  // Archiving the project
  'Archived project': 'Projekt zarchiwizowany',
  'This project is archived and hidden from the active list. Nothing was deleted.':
    'Ten projekt jest zarchiwizowany i ukryty na liście aktywnych. Nic nie zostało usunięte.',
  'The project will disappear from the active list. You can restore it with all its data at any time.':
    'Projekt zniknie z listy aktywnych. Możesz go w każdej chwili przywrócić wraz ze wszystkimi danymi.',
  'Restore project': 'Przywróć projekt',
  'Archive project': 'Archiwizuj projekt',
  'Could not change the archive state': 'Nie udało się zmienić stanu archiwizacji',

  // Export
  'Import and export': 'Import i eksport',
  'Download the project or a list of tasks for a spreadsheet. The JSON export includes attachment names only.':
    'Pobierz dane projektu lub listę zadań do arkusza. Eksport JSON zawiera nazwy załączników, bez samych plików.',
  'Project (JSON)': 'Projekt (JSON)',
  'Tasks (CSV)': 'Zadania (CSV)',

  // Import from Trello. The menu entries are quoted as Trello shows them, with a gloss.
  'Import from Trello': 'Import z Trello',
  'In the Trello board menu, choose “Print, export, and share”, then “Export as JSON”. The import skips archived lists and cards, and ignores assignments. Items go to the Backlog as Should Have, outside the Workboard.':
    'W menu tablicy Trello wybierz „Print, export, and share”, a następnie „Export as JSON”. Import pomija zarchiwizowane listy i karty oraz przypisania osób. Dane trafią do Backlogu jako Should Have, poza Tablicą.',
  'That file is not JSON. In Trello: board menu → Print, export, and share → Export as JSON.':
    'Ten plik nie jest w formacie JSON. W Trello: menu tablicy → Print, export, and share → Export as JSON.',
  'A Trello card becomes': 'Karta Trello staje się',
  '<1>a task.</1> Each list becomes a backlog item holding its cards, which keep their labels, date, checklists, comments, and links.':
    '<1>zadaniem.</1> Każda lista staje się elementem backlogu zawierającym swoje karty, które zachowują etykiety, termin, listy kontrolne, komentarze i linki.',
  '<1>a backlog item.</1> The entries of its checklists become its tasks; its labels and date are written into its description.':
    '<1>elementem backlogu.</1> Pozycje jej list kontrolnych stają się jego zadaniami; jej etykiety i termin są zapisywane w jego opisie.',
  'Category of the tasks': 'Kategoria zadań',
  'Used unless a card’s label names a kind of work, such as “Art” or “Code”.':
    'Stosowana, chyba że etykieta karty wskazuje rodzaj pracy, np. „Art” lub „Code”.',
  'Trello export': 'Eksport z Trello',
  'The import failed': 'Import się nie powiódł',
  'Importing…': 'Importowanie…',
  // The counted nouns stand in the accusative after „Zaimportowano”.
  'Imported {items} and {tasks}': 'Zaimportowano {items} i {tasks}',
  'Open the Backlog': 'Otwórz Backlog',
};

export const plurals: Record<string, PluralForms> = {
  'backlog item': ['element backlogu', 'elementy backlogu', 'elementów backlogu'],
  'new label': ['nową etykietę', 'nowe etykiety', 'nowych etykiet'],
  // English keeps "entries" for every count, so the plural is the key.
  'checklist entries': [
    'pozycję listy kontrolnej',
    'pozycje listy kontrolnej',
    'pozycji listy kontrolnej',
  ],
};
