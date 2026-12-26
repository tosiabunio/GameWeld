import type { PluralForms } from '../index.ts';

/**
 * Polish: the vocabulary every screen shares. The product's own terms follow one glossary, so
 * that a thing is called the same everywhere:
 *
 *   Backlog → Backlog · Breakdown → Podział · Workboard → Tablica · My tasks → Moje zadania
 *   backlog item → element · task → zadanie · scope → zakres · out of scope → poza zakresem
 *   Must/Should/Could/Won't Have stay as they are: teams say them in English
 *   Open → Otwarty · Ready for Review → Do przeglądu · Done → Gotowe
 *   Code → Kod · Assets → Assety · Content → Treść
 *   Game Director → Dyrektor gry · Developer → Deweloper · Tester → Tester
 *   assignee → osoba przypisana · label → etykieta · checklist → lista kontrolna
 */
export const texts: Record<string, string> = {
  '{field} changed while you were editing.': 'Podczas edycji zmieniła się wartość pola „{field}”.',
  'Discard unsaved changes and leave this page?':
    'Odrzucić niezapisane zmiany i opuścić tę stronę?',
  'Draft not saved on this device. Keep this page open.':
    'Nie zapisano szkicu na tym urządzeniu. Nie zamykaj strony.',
  'Draft restored from this browser. Changes have not been sent to the server.':
    'Przywrócono szkic z przeglądarki. Zmiany nie trafiły jeszcze na serwer.',
  'Draft saved in this browser for 7 days.': 'Szkic zapisany w tej przeglądarce na 7 dni.',
  'Draft not saved. Keep this page open.': 'Nie zapisano szkicu. Nie zamykaj strony.',
  'Draft saved locally for 7 days': 'Szkic zapisany lokalnie na 7 dni',
  'Draft restored from this browser': 'Odzyskano szkic z przeglądarki',
  'Discard draft': 'Odrzuć szkic',
  'Keep draft and close': 'Zachowaj szkic i zamknij',
  'Connecting to live updates…': 'Łączenie z serwerem…',
  'Live updates connected': 'Aktualizacje na żywo są włączone',
  'Live updates restored': 'Przywrócono aktualizacje na żywo',
  'Reconnecting… Data may be out of date.': 'Przywracanie połączenia… Dane mogą być nieaktualne.',
  'Offline. Data may be out of date.': 'Brak połączenia. Dane mogą być nieaktualne.',
  'Saved version': 'Zapisana wersja',
  '(empty)': '(puste)',
  'Keep my draft': 'Zachowaj mój szkic',
  'Use saved version': 'Użyj zapisanej wersji',
  'Your draft is still here. Review the current values before saving again.':
    'Szkic został zachowany. Sprawdź bieżące wartości przed ponownym zapisem.',
  // Domain labels (packages/domain), looked up by their English text.
  'Must Have': 'Must Have',
  'Should Have': 'Should Have',
  'Could Have': 'Could Have',
  "Won't Have": "Won't Have",
  'Ready for Review': 'Do przeglądu',
  Open: 'Otwarty',
  Done: 'Gotowe',
  Code: 'Kod',
  Assets: 'Assety',
  Content: 'Treść',
  'Game Director': 'Dyrektor gry',
  Developer: 'Deweloper',
  Tester: 'Tester',
  Observer: 'Obserwator',

  // Sections
  Backlog: 'Backlog',
  Breakdown: 'Podział',
  Workboard: 'Tablica',
  'My tasks': 'Moje zadania',
  Settings: 'Ustawienia',

  // Verbs and small words used everywhere
  Save: 'Zapisz',
  Cancel: 'Anuluj',
  Add: 'Dodaj',
  Edit: 'Edytuj',
  Delete: 'Usuń',
  Remove: 'Usuń',
  Restore: 'Przywróć',
  Rename: 'Zmień nazwę',
  Archive: 'Archiwizuj',
  Accept: 'Zaakceptuj',
  Reject: 'Odrzuć',
  Approve: 'Zatwierdź',
  Withdraw: 'Wycofaj',
  Import: 'Importuj',
  'Saved.': 'Zapisano.',
  'Saving…': 'Zapisywanie…',
  'Something went wrong': 'Coś poszło nie tak',
  Title: 'Tytuł',
  Name: 'Nazwa',
  Description: 'Opis',
  Category: 'Kategoria',
  Assignee: 'Osoba przypisana',
  Unassigned: 'Nieprzypisane',
  Labels: 'Etykiety',
  'Due date': 'Termin',
  Blocked: 'Zablokowane',
  Checklist: 'Lista kontrolna',
  Comments: 'Komentarze',
  Comment: 'Komentarz',
  Attachments: 'Załączniki',
  Links: 'Linki',
  History: 'Historia',
  Complete: 'Ukończone',
  Unplaced: 'Poza tablicą',
  Deleted: 'Usunięte',
  'Out of scope': 'Poza zakresem',
  No: 'Nie',
  Yes: 'Tak',
};

export const plurals: Record<string, PluralForms> = {
  task: ['zadanie', 'zadania', 'zadań'],
  item: ['element', 'elementy', 'elementów'],
  card: ['karta', 'karty', 'kart'],
  day: ['dzień', 'dni', 'dni'],
  comment: ['komentarz', 'komentarze', 'komentarzy'],
  link: ['link', 'linki', 'linków'],
  label: ['etykieta', 'etykiety', 'etykiet'],
  request: ['prośba', 'prośby', 'próśb'],
  member: ['osoba', 'osoby', 'osób'],
  project: ['projekt', 'projekty', 'projektów'],
};
