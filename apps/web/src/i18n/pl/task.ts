import type { PluralForms } from '../index.ts';

/** Polish: the task's window and what it holds: checklist, comments, attachments, links. */
export const texts: Record<string, string> = {
  'Assign task': 'Przypisz zadanie',
  'Search people': 'Szukaj osoby',
  'Search people…': 'Szukaj osoby…',
  'Clear search': 'Wyczyść wyszukiwanie',
  'Search results': 'Wyniki wyszukiwania',
  'No matching people': 'Nie znaleziono osoby',
  '{count} of {total}': '{count} z {total}',
  // The task's window
  Task: 'Zadanie',
  'Task: {title}': 'Zadanie: {title}',
  'Complete [action]': 'Ukończ',
  Resources: 'Zasoby',
  Properties: 'Właściwości',
  'Task history': 'Historia zadania',
  'Write a comment…': 'Napisz komentarz…',
  'completed {date}': 'ukończono {date}',
  'Could not load the task': 'Nie udało się wczytać zadania',
  'Mark complete': 'Oznacz jako ukończone',
  'Marks the task complete': 'Oznacza zadanie jako ukończone',
  'Marks the task complete and moves its card to Done on {board}':
    'Oznacza zadanie jako ukończone i przenosi jego kartę do kolumny Gotowe na tablicy {board}',
  'Task resources': 'Zasoby zadania',
  'Close task': 'Zamknij zadanie',
  'Unsaved changes': 'Niezapisane zmiany',
  'Closing will discard your unsaved changes.':
    'Zamknięcie okna spowoduje utratę niezapisanych zmian.',
  'Discard and close': 'Odrzuć zmiany i zamknij',
  'Keep editing': 'Edytuj dalej',

  // Title, description, category, assignee
  'What is the desired result, and how could someone check it?':
    'Jaki ma być rezultat i jak można go sprawdzić?',
  'Free-form notes, links to references, anything useful.':
    'Dowolne notatki, linki do materiałów, wszystko, co się przyda.',
  'Click to edit the title': 'Kliknij, aby edytować tytuł',
  'Click to edit the description': 'Kliknij, aby edytować opis',
  'Edit task': 'Edytuj zadanie',
  'Task category': 'Kategoria zadania',
  'Game mechanics, systems and tools.': 'Mechaniki gry, systemy i narzędzia.',
  'Art, models, animation and sound.': 'Grafika, modele, animacje i dźwięki.',
  'Levels, dialogue and game balance.': 'Poziomy, dialogi i balans rozgrywki.',
  'Save the task to apply the change.': 'Aby zatwierdzić zmianę, zapisz zadanie.',
  'The category is locked while this task is on a Workboard.':
    'Nie można zmienić kategorii, gdy zadanie jest na Tablicy.',
  'Assigned to {name}.': 'Przypisano: {name}.',
  'Unassigned.': 'Usunięto przypisanie.',

  // Reopen
  Reopen: 'Otwórz ponownie',
  'Reopen task': 'Otwórz zadanie ponownie',
  'Reopening marks the task unfinished. If its backlog item is Ready for Review or accepted as Done, the item returns to Open and any acceptance is kept in history.':
    'Ponowne otwarcie oznacza zadanie jako nieukończone. Jeśli jego element backlogu ma stan Do przeglądu albo został zaakceptowany jako Gotowe, element wraca do stanu Otwarty, a akceptacja pozostaje w historii.',

  // Game Director actions
  'Game Director actions': 'Działania Dyrektora gry',
  'Current backlog item': 'Obecny element Backlogu',
  'Move task…': 'Przenieś zadanie…',
  'From [move task]': 'Z elementu',
  'To [move task]': 'Do elementu',
  'Search backlog…': 'Szukaj w Backlogu…',
  'No matching items': 'Brak pasujących elementów',
  'No other backlog items': 'Brak innych elementów w Backlogu',
  'Add another item to the backlog before moving the task.':
    'Dodaj inny element do Backlogu, aby przenieść do niego zadanie.',
  'Could not load backlog items.': 'Nie udało się wczytać elementów Backlogu.',
  'Could not move the task. Please try again.':
    'Nie udało się przenieść zadania. Spróbuj ponownie.',
  'Move task': 'Przenieś zadanie',
  'This task is deleted and excluded from its item’s completion check. Restoring an unfinished task adds it back to the active Workboard when its item is in scope.':
    'To zadanie jest usunięte i nie liczy się przy sprawdzaniu ukończenia jego elementu. Przywrócenie nieukończonego zadania umieszcza je z powrotem na aktywnej Tablicy, jeśli jego element jest w zakresie.',
  'The request to add this task to the “<1>{board}</1>” Workboard will be rejected.':
    'Wniosek o dodanie zadania do Tablicy „<1>{board}</1>” zostanie odrzucony.',
  'The task will be removed from the “<1>{board}</1>” Workboard without being marked as done.':
    'Zadanie zniknie z Tablicy „<1>{board}</1>” i nie zostanie oznaczone jako wykonane.',
  'The task will be removed from the “<1>{board}</1>” Workboard.':
    'Zadanie zniknie z Tablicy „<1>{board}</1>”.',
  'The task won’t be marked as done.': 'Zadanie nie zostanie oznaczone jako wykonane.',
  'Completing “<1>{item}</1>” will no longer require this task.':
    'Nie będzie już wymagane do ukończenia elementu „<1>{item}</1>”.',
  'You can restore this task with its full history.':
    'Możesz przywrócić zadanie wraz z całą historią.',
  'Deleted tasks can be restored.': 'Usunięte zadanie można przywrócić.',
  'Deleting…': 'Usuwanie…',
  'Restore task': 'Przywróć zadanie',
  'Delete task': 'Usuń zadanie',

  // Labels, due date, blocked
  'Task due date': 'Termin zadania',
  'Set due date': 'Ustaw termin',
  'Clear date': 'Usuń termin',
  'Previous month': 'Poprzedni miesiąc',
  'Next month': 'Następny miesiąc',
  'Mon Tue Wed Thu Fri Sat Sun': 'Pn Wt Śr Cz Pt So Nd',
  Today: 'Dzisiaj',
  Tomorrow: 'Jutro',
  'In a week': 'Za tydzień',
  'Today, {day}': 'Dziś, {day}',
  'In {n} {days}': 'Za {n} {days}',
  '{n} {days} overdue': '{n} {days} po terminie',
  'MM/DD/YYYY': 'DD.MM.RRRR',
  'Enter a valid date (MM/DD/YYYY).': 'Wpisz poprawną datę w formacie DD.MM.RRRR.',
  None: 'Brak',
  Unblock: 'Odblokuj',
  'Block status': 'Blokada',
  'Not blocked': 'Bez blokady',
  'Block…': 'Zablokuj…',
  'Block task': 'Zablokuj zadanie',
  'Block task [action]': 'Zablokuj',
  'Reason [task block]': 'Powód blokady',
  'No reason provided.': 'Nie podano powodu.',
  'What is the team waiting for?': 'Na co czeka zespół?',
  'Your team will see the reason in the task details.':
    'Zespół zobaczy powód blokady w szczegółach zadania.',
  'Could not block the task. Please try again.':
    'Nie udało się zablokować zadania. Spróbuj ponownie.',
  '+ Add label': '+ Dodaj etykietę',
  'Add label': 'Dodaj etykietę',
  'No labels in this project yet.': 'W tym projekcie nie ma jeszcze etykiet.',
  'Label name': 'Nazwa etykiety',
  'Task labels': 'Etykiety zadania',
  'Project labels': 'Etykiety projektu',
  'Search labels…': 'Szukaj etykiety…',
  'No matching labels': 'Brak pasujących etykiet',
  '{count} of {total} selected': 'Wybrano {count} z {total}',
  'New label': 'Nowa etykieta',
  'Edit label': 'Edytuj etykietę',
  Colour: 'Kolor',
  Preview: 'Podgląd',
  'Changes will apply to all tasks with this label.':
    'Zmiana obejmie wszystkie zadania z tą etykietą.',
  'The new label will be added to this task.': 'Nowa etykieta zostanie dodana do tego zadania.',
  'Delete label?': 'Usunąć etykietę?',
  'This will remove the label from the project and all its tasks. This action cannot be undone.':
    'Usuniesz tę etykietę z projektu i ze wszystkich jego zadań. Tej operacji nie można cofnąć.',
  'The label was created but could not be added to this task.':
    'Utworzono etykietę, ale nie udało się dodać jej do zadania.',
  'Delete label': 'Usuń etykietę',
  'Edit label {name}': 'Edytuj etykietę {name}',
  'New label name': 'Nazwa nowej etykiety',
  'Label colour': 'Kolor etykiety',
  red: 'czerwony',
  orange: 'pomarańczowy',
  yellow: 'żółty',
  green: 'zielony',
  teal: 'morski',
  blue: 'niebieski',
  purple: 'fioletowy',
  gray: 'szary',

  // Checklist
  'Edit item [checklist]': 'Edytuj punkt',
  'Completed [checklist]': 'Wykonano',
  'Enter item text…': 'Wpisz treść punktu…',
  '<1>Enter</1> saves': '<1>Enter</1> zapisuje',
  '<1>Esc</1> cancels': '<1>Esc</1> anuluje',
  'Couldn’t save changes. Please try again.': 'Nie udało się zapisać zmian. Spróbuj ponownie.',
  'Remove checklist item?': 'Usunąć punkt listy?',
  'Remove item [checklist]': 'Usuń punkt',
  'Only this checklist item will be removed. The task will stay in place.':
    'Usuniesz tylko ten punkt. Zadanie pozostanie bez zmian.',
  'Couldn’t remove the checklist item. Please try again.':
    'Nie udało się usunąć punktu. Spróbuj ponownie.',
  'Close without saving the checklist changes?':
    'Zamknąć bez zapisywania zmian na liście kontrolnej?',
  'Checklist: {done} of {total} done': 'Lista kontrolna: wykonano {done} z {total}',
  'Checklist progress': 'Postęp listy kontrolnej',
  'Rename {title}': 'Zmień nazwę: {title}',
  'Remove {title}': 'Usuń: {title}',
  'Item text': 'Treść punktu',
  'Click to rename': 'Kliknij, aby zmienić nazwę',
  'Add checklist item': 'Dodaj punkt listy kontrolnej',
  'New item [checklist]': 'Nowy punkt',
  'Add item [checklist]': 'Dodaj punkt',
  'Type a step or paste a list…': 'Wpisz krok lub wklej listę…',
  '<1>Enter</1> adds an item': '<1>Enter</1> dodaje punkt',
  'Each pasted line becomes a separate item.': 'Każdy wklejony wiersz to osobny punkt.',
  'Each item can have up to 500 characters.': 'Każdy punkt może mieć do 500 znaków.',
  'Couldn’t add the item. Please try again.': 'Nie udało się dodać punktu. Spróbuj ponownie.',
  'Couldn’t add all items. Check the list before trying again.':
    'Nie udało się dodać wszystkich punktów. Przed kolejną próbą sprawdź listę.',
  'New checklist item': 'Nowy punkt listy kontrolnej',

  // Comments
  'No comments yet.': 'Nie ma jeszcze komentarzy.',
  'Your comment': 'Twój komentarz',
  'Type @ to mention someone': 'Wpisz @, aby kogoś oznaczyć',
  'Draft not saved': 'Nie zapisano szkicu',
  'Keep this page open': 'Nie zamykaj strony',
  'Draft restored': 'Odzyskano szkic',
  'Only in this browser': 'Tylko w tej przeglądarce',
  'Draft saved': 'Zapisano szkic',
  'Locally for 7 days': 'Lokalnie na 7 dni',
  'Shorten the comment to 20,000 characters or fewer.': 'Skróć komentarz do 20 000 znaków.',
  Rejected: 'Odrzucono',
  edited: 'edytowano',
  'Edit comment': 'Edytuj komentarz',
  'Edit comment [heading]': 'Edycja komentarza',
  'Save changes': 'Zapisz zmiany',
  'Another version was saved while you were editing.':
    'W trakcie edycji zapisano inną wersję komentarza.',
  'Delete comment': 'Usuń komentarz',
  'Delete comment?': 'Usunąć komentarz?',
  'You’re deleting someone else’s comment.': 'Usuwasz komentarz innej osoby.',
  'This cannot be undone.': 'Tej operacji nie można cofnąć.',
  'Couldn’t delete this comment. Please try again.':
    'Nie udało się usunąć komentarza. Spróbuj ponownie.',
  'Could not refresh the comments': 'Nie udało się odświeżyć komentarzy.',
  'Comment text': 'Treść komentarza',
  'Add comment': 'Dodaj komentarz',
  'Mention a member': 'Wspomnij osobę',
  'Markdown works here: **bold**, lists, links. Type @ to mention someone.':
    'Działa tu Markdown: **pogrubienie**, listy, linki. Wpisz @, aby o kimś wspomnieć.',

  // Attachments
  'Upload failed': 'Nie udało się przesłać pliku',
  'Delete attachment?': 'Usunąć załącznik?',
  'Delete attachment': 'Usuń załącznik',
  Cover: 'Okładka',
  'The most recent remaining image will become the cover.':
    'Nową okładką zostanie najnowszy z pozostałych obrazów.',
  'The most recent eligible image will become the cover.':
    'Nową okładką zostanie najnowszy dostępny obraz.',
  'The task will no longer have a cover.': 'Po usunięciu pliku zadanie zostanie bez okładki.',
  'The Backlog item will no longer have a cover.':
    'Po usunięciu pliku element Backlogu zostanie bez okładki.',
  'You’re deleting a file uploaded by someone else.': 'Usuwasz plik dodany przez inną osobę.',
  'Couldn’t delete this attachment. Please try again.':
    'Nie udało się usunąć załącznika. Spróbuj ponownie.',
  'No attachments yet.': 'Nie ma jeszcze załączników.',
  cover: 'okładka',
  'Remove cover': 'Usuń okładkę',
  'Use as cover': 'Ustaw jako okładkę',
  'Delete attachment {name}': 'Usuń załącznik {name}',
  'Add attachment': 'Dodaj załącznik',
  'Choose files': 'Wybierz pliki',
  'Drag files here': 'Przeciągnij pliki tutaj',
  'Drop files here': 'Upuść pliki tutaj',
  'You can add multiple files at once.': 'Możesz dodać kilka plików naraz.',
  Uploading: 'Przesyłanie',
  'Files uploaded': 'Przesłane pliki',
  'Could not refresh the attachments': 'Nie udało się odświeżyć listy załączników',
  'Drop a PNG, JPEG, GIF, or WebP image on a card to make it the cover.':
    'Upuść na kartę obraz PNG, JPEG, GIF lub WebP, aby ustawić go jako okładkę.',

  // Links, and the side panels' titles (ResourcePanel shows the English title it is given)
  'No links yet.': 'Nie ma jeszcze linków.',
  'Remove link?': 'Usunąć link?',
  'Remove link': 'Usuń link',
  'The link will be removed only from this task.': 'Link zniknie tylko z tego zadania.',
  'The link will be removed only from this backlog item.':
    'Link zniknie tylko z tego elementu Backlogu.',
  'The linked page will stay intact.': 'Strona docelowa pozostanie bez zmian.',
  'Couldn’t remove the link. Please try again.': 'Nie udało się usunąć linku. Spróbuj ponownie.',
  'Remove link {name}': 'Usuń link {name}',
  'Add link': 'Dodaj link',
  'Link name': 'Nazwa linku',
  optional: 'opcjonalnie',
  'e.g. Documentation': 'Np. Dokumentacja',
  'Enter a full URL starting with https:// or http://.':
    'Podaj pełny adres zaczynający się od https:// lub http://.',
  'Shorten the URL to 2,000 characters or fewer.': 'Skróć adres URL do 2000 znaków.',
  'Couldn’t add the link. Please try again.': 'Nie udało się dodać linku. Spróbuj ponownie.',
  URL: 'Adres URL',
  Label: 'Etykieta',
  Optional: 'Opcjonalnie',
  Dependencies: 'Zależności',
};

export const plurals: Record<string, PluralForms> = {};
