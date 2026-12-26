import type { PluralForms } from '../index.ts';

/** Polish: the Backlog, the Breakdown with its review and dependencies, My tasks, and the lanes. */
export const texts: Record<string, string> = {
  // Backlog
  '{items} · {count} on the Workboard': '{items} · {count} na Tablicy',
  'Open {title} in the Breakdown': 'Otwórz „{title}” w Podziale',
  'Open in the Breakdown': 'Otwórz w Podziale',
  'Item actions': 'Działania elementu',
  'Position in category': 'Pozycja w kategorii',
  '{position} of {total}': '{position} z {total}',
  'MoSCoW category': 'Kategoria MoSCoW',
  'Clear filters and search to reorder items.':
    'Wyczyść filtry i wyszukiwanie, aby zmienić kolejność.',
  'This is the only item in this category.': 'To jedyny element w tej kategorii.',
  'Changing the category moves this item to the end of the new list.':
    'Po zmianie kategorii element trafi na koniec nowej listy.',
  'Move {title} up': 'Przesuń „{title}” w górę',
  'Move up': 'W górę',
  'Move {title} down': 'Przesuń „{title}” w dół',
  'Move down': 'W dół',
  'Move {title} to category': 'Przenieś „{title}” do kategorii',
  'Completed tasks / all tasks': 'Ukończone zadania / wszystkie zadania',
  '{completed}/{total} tasks': '{completed}/{total} zadań',
  'No tasks yet': 'Brak zadań',
  'On {name}': 'Na tablicy {name}',
  'Awaiting acceptance': 'Do akceptacji',
  Next: 'Następny',
  'To Workboard': 'Na Tablicę',
  Accepted: 'Zaakceptowany',
  'Uploading…': 'Przesyłanie…',
  'Scope limit reached ({count}/{limit})': 'Osiągnięto limit zakresu ({count}/{limit})',
  'Add to {board} · next in priority': 'Dodaj do tablicy {board} · następny według priorytetu',
  'Add to {board} · “{title}” is next in priority':
    'Dodaj do tablicy {board} · następny według priorytetu jest „{title}”',
  'Add to {board}': 'Dodaj do tablicy {board}',
  'Add {title} to Workboard': 'Dodaj „{title}” do Tablicy',
  'Add {title} to scope': 'Dodaj „{title}” do zakresu',
  'Add to scope?': 'Dodać do zakresu?',
  'Add to scope': 'Dodaj do zakresu',
  'Adding…': 'Dodawanie…',
  'Scope is full': 'Zakres jest pełny',
  'To add this item, first remove another item from the Workboard scope.':
    'Aby dodać ten element, najpierw usuń inny z zakresu Tablicy.',
  'This is the last available slot.': 'To ostatnie wolne miejsce w zakresie.',
  'Next in priority order': 'Następny element według priorytetu',
  '“{title}” has higher priority.': 'Wyższy priorytet ma „{title}”.',
  'New cards': 'Nowe karty',
  'Each will go to the To Do column for its category.':
    'Każda trafi do kolumny „To Do” swojej kategorii.',
  'Already on the Workboard': 'Już na Tablicy',
  'The card will stay in its column and lose the “Out of scope” label.':
    'Karta zostanie w swojej kolumnie i straci oznaczenie „Poza zakresem”.',
  'The cards will stay in their columns and lose the “Out of scope” label.':
    'Karty zostaną w swoich kolumnach i stracą oznaczenie „Poza zakresem”.',
  'This item has no tasks yet.': 'Ten element nie ma jeszcze zadań.',
  'The pending request to add a task will be approved automatically.':
    'Wniosek o dodanie zadania zostanie automatycznie zatwierdzony.',
  'Pending requests will be approved automatically ({count}).':
    'Oczekujące wnioski zostaną automatycznie zatwierdzone ({count}).',
  'Tasks added later in Breakdown will also appear on the Workboard.':
    'Zadania dodane później w Podziale też trafią na Tablicę.',
  'Add item to {category}': 'Dodaj element do kategorii {category}',
  'New item': 'Nowy element',
  'New item in {category}': 'Nowy element w kategorii {category}',

  // Breakdown: the list of items and an item's page
  'Backlog items': 'Elementy backlogu',
  'No backlog items yet. Add some on the Backlog tab.':
    'Brak elementów backlogu. Dodaj je w zakładce Backlog.',
  'Choose a backlog item to see its breakdown.':
    'Wybierz element backlogu, aby zobaczyć jego podział.',
  'Could not load the item': 'Nie udało się wczytać elementu',
  'Could not load the Backlog': 'Nie udało się wczytać Backlogu',
  'Could not load the tasks': 'Nie udało się wczytać zadań',
  Archived: 'Zarchiwizowany',
  'Completed tasks': 'Ukończone zadania',
  'History [item]': 'Historia elementu',
  '{completed}/{total} tasks complete': 'Ukończono {completed} z {total}',
  Tasks: 'Zadania',
  'New task': 'Nowe zadanie',
  'How are tasks grouped?': 'Jak grupujemy zadania?',
  'Grouped by nature; any combination is fine and no category is required. While the item is on the Workboard, new tasks go straight to its To Do columns.':
    'Pogrupowane według rodzaju; każda kombinacja jest dobra i żadna kategoria nie jest wymagana. Gdy element jest na Tablicy, nowe zadania trafiają od razu do jego kolumn „To Do”.',
  'Item resources': 'Zasoby elementu',
  Dependencies: 'Zależności',
  'Restore item': 'Przywróć element',
  'Archive item': 'Archiwizuj element',
  'Archived item': 'Zarchiwizowany element',
  'This item is hidden from the Backlog. Restore it to plan it again.':
    'Ten element jest ukryty w Backlogu. Przywróć go, aby znów go planować.',
  'Archive item?': 'Zarchiwizować element?',
  'Archiving blocked': 'Archiwizacja zablokowana',
  'Archiving…': 'Archiwizowanie…',
  '{action} {title}': '{action} {title}',
  'Show tasks': 'Pokaż zadania',
  'First, finish these tasks or remove them from the “<1>{board}</1>” Workboard.':
    'Najpierw ukończ te zadania lub zdejmij je z Tablicy „<1>{board}</1>”.',
  'This item will be hidden from the Backlog.': 'Element zniknie z Backlogu.',
  'The item and its cards will be removed from the “<1>{board}</1>” Workboard.':
    'Z Tablicy „<1>{board}</1>” znikną też wszystkie karty tego elementu.',
  'Any cards still on the active Workboard will be removed.':
    'Jeśli na aktywnej Tablicy są jeszcze karty tego elementu, znikną z niej.',
  'The request to add a task to the “<1>{board}</1>” Workboard will be rejected.':
    'Wniosek o dodanie zadania do Tablicy „<1>{board}</1>” zostanie odrzucony.',
  'All pending requests for these tasks will be rejected ({count}).':
    'Wszystkie oczekujące wnioski dotyczące tych zadań zostaną odrzucone ({count}).',
  'You can restore this item with its tasks and history.':
    'Możesz przywrócić element wraz z zadaniami i historią.',
  'You can restore this item with its history.': 'Możesz przywrócić element wraz z historią.',
  'Click to edit the title': 'Kliknij, aby edytować tytuł',
  'Edit item': 'Edytuj element',
  'No description yet.': 'Brak opisu.',
  'Click to edit the description': 'Kliknij, aby edytować opis',
  'No description yet. Click to add one.': 'Brak opisu. Kliknij, aby go dodać.',
  'What should players experience? How will the team know this is ready?':
    'Czego mają doświadczyć gracze? Po czym zespół pozna, że to jest gotowe?',
  'No description.': 'Brak opisu.',
  'Free-form. Describe the intended result however suits the team; nothing here is required.':
    'Dowolna forma. Opisz zamierzony efekt tak, jak pasuje zespołowi; nic tutaj nie jest wymagane.',
  'Dismiss writing prompt': 'Ukryj podpowiedź',
  Dismiss: 'Ukryj',

  // Breakdown: an item's tasks, by category
  'Could not place the task': 'Nie udało się umieścić zadania',
  'Could not add the task': 'Nie udało się dodać zadania',
  'This item is accepted. Adding or reopening a task returns it to Open; the acceptance stays in history.':
    'Ten element jest zaakceptowany. Dodanie lub ponowne otwarcie zadania przywraca mu stan Otwarty; akceptacja pozostaje w historii.',
  'Adding or reopening a task will return this item to Open.':
    'Dodanie lub ponowne otwarcie zadania przywróci element do stanu „Otwarty”.',
  '{category} tasks': 'Zadania: {category}',
  'Expand {category} tasks': 'Rozwiń zadania: {category}',
  'Collapse {category} tasks': 'Zwiń zadania: {category}',
  'No {category} tasks.': 'Brak zadań w kategorii „{category}”.',
  'Could not assign the task': 'Nie udało się przypisać zadania',
  'Could not complete the task': 'Nie udało się ukończyć zadania',
  'Mark {title} complete': 'Oznacz „{title}” jako ukończone',
  'Mark complete': 'Oznacz jako ukończone',
  'Add to Workboard': 'Dodaj do Tablicy',
  'Place as exception': 'Umieść jako wyjątek',
  'Placement requested': 'Prośba o pracę poza zakresem',
  'Could not withdraw the request': 'Nie udało się wycofać prośby',
  'Request placement of {title}': 'Poproś o pracę poza zakresem: „{title}”',
  'Open Workboard': 'Otwórz Tablicę',
  'Place this task on “{board}”.': 'Zadanie trafi na Tablicę „{board}”.',
  'Add to “{board}” outside the current scope.': 'Dodaj do Tablicy „{board}” poza zakresem.',
  'Finish this task outside the Workboard.': 'Zakończ zadanie poza Tablicą.',
  'Out-of-scope work': 'Praca poza zakresem',
  'The Game Director will review your request.': 'Prośba trafi do dyrektora gry.',
  'Ask the Game Director to add this task to “{board}” outside the current scope.':
    'Poproś dyrektora gry o dodanie zadania do Tablicy „{board}” poza bieżącym zakresem.',
  'Withdraw request': 'Wycofaj prośbę',
  'Awaiting the Game Director’s decision.': 'Prośba czeka na decyzję dyrektora gry.',
  '(optional)': '(opcjonalnie)',
  'Could not send the request': 'Nie udało się wysłać prośby',
  Reason: 'Powód',
  'Send request': 'Wyślij prośbę',
  'Hide deleted tasks': 'Ukryj usunięte zadania',
  'Show {count} {tasks}': 'Pokaż {count} {tasks}',
  'Add {category} task': 'Dodaj zadanie: {category}',
  'New {category} task': 'Nowe zadanie: {category}',

  // Review and acceptance
  Review: 'Przegląd',
  'Every task is complete. This item is ready for approval.':
    'Wszystkie zadania ukończone. Element czeka na akceptację.',
  ' A Game Director or a member with the acceptance permission accepts it.':
    ' Akceptuje go Dyrektor gry lub osoba z uprawnieniem do akceptacji.',
  'Accept as Done': 'Zaakceptuj jako Gotowe',
  'Accept item': 'Zaakceptuj element',
  'Reject item': 'Odrzuć element',
  'Note (optional)': 'Notatka (opcjonalnie)',
  'What needs to change': 'Co trzeba zmienić',
  'Accepted work is finished: the item leaves the Workboard with all its tasks, freeing a place in the scope of {board}. The tasks stay complete and remain here in the Breakdown.':
    'Zaakceptowana praca jest zakończona: element opuszcza Tablicę wraz ze wszystkimi zadaniami, zwalniając miejsce w zakresie tablicy {board}. Zadania pozostają ukończone i są nadal widoczne tutaj, w Podziale.',
  'Accepted work is finished: the item leaves the Workboard with all its tasks. The tasks stay complete and remain here in the Breakdown.':
    'Zaakceptowana praca jest zakończona: element opuszcza Tablicę wraz ze wszystkimi zadaniami. Zadania pozostają ukończone i są nadal widoczne tutaj, w Podziale.',
  'The rejection is recorded as a comment. Then reopen a task or add a follow-up task in the Breakdown; the item stays Ready for Review until a task changes.':
    'Odrzucenie zostaje zapisane jako komentarz. Następnie otwórz ponownie zadanie albo dodaj kolejne w Podziale; element pozostaje w stanie Do przeglądu, dopóki jakieś zadanie się nie zmieni.',
  'Confirm acceptance': 'Potwierdź akceptację',
  'Record rejection': 'Zapisz odrzucenie',
  '<1>Accepted</1> by {name} on {date}': '<1>Zaakceptowano</1> przez {name}, {date}',
  '“{note}”': '„{note}”',
  'Acceptance history': 'Historia akceptacji',
  'Accepted by {name} on {date}': 'Zaakceptowano przez {name}, {date}',
  'Current acceptance by {name} on {date}': 'Obecna akceptacja: {name}, {date}',
  'superseded {date}': 'unieważniona {date}',

  // Dependencies
  'Depends on': 'Zależy od',
  'Nothing. Dependencies are informational: they never block work.':
    'Od niczego. Zależności mają charakter informacyjny: nigdy nie blokują pracy.',
  'Remove dependency?': 'Usunąć zależność?',
  'Remove dependency': 'Usuń zależność',
  'Only the dependency will be removed.': 'Usuniesz tylko powiązanie.',
  'Both items will stay in the backlog.': 'Oba elementy pozostaną w Backlogu.',
  'Couldn’t remove the dependency. Please try again.':
    'Nie udało się usunąć zależności. Spróbuj ponownie.',
  'Remove dependency on {title}': 'Usuń zależność od „{title}”',
  'Add dependency': 'Dodaj zależność',
  'Item this one depends on': 'Element, od którego zależy ten',
  'Select a backlog item': 'Wybierz element Backlogu',
  'No items available': 'Brak dostępnych elementów',
  'This dependency won’t block work.': 'Ta zależność nie blokuje pracy.',
  'There are no other items to link.': 'Nie ma innych elementów do powiązania.',
  'Couldn’t add the dependency. Please try again.':
    'Nie udało się dodać zależności. Spróbuj ponownie.',
  'Needed by': 'Wymagany przez',

  // My tasks
  'Could not load your tasks': 'Nie udało się wczytać zadań',
  'Priority {place} of {total}': 'Priorytet {place} z {total}',
  'No unfinished tasks are assigned to you in this project.':
    'W tym projekcie nie masz przypisanych nieukończonych zadań.',
  'Drag cards or use the card menu to set your own order. Only you can see it.':
    'Ustal kolejność, przeciągając karty lub korzystając z ich menu. Tylko Ty ją widzisz.',
  'Only you can see this order.': 'Tylko Ty widzisz tę kolejność.',
  'My order': 'Moja kolejność',
  'Move up [priority]': 'Wyżej',
  'Move down [priority]': 'Niżej',
  'This task will leave your list.': 'Zadanie zniknie z Twojej listy.',
  'My tasks, in my order': 'Moje zadania, w mojej kolejności',

  // Lanes of cards
  Column: 'Kolumna',
  'Visible column': 'Widoczna kolumna',
  'Show earlier columns, {count} hidden': 'Pokaż wcześniejsze kolumny, ukrytych: {count}',
  '← {count} more': '← jeszcze {count}',
  'Show later columns, {count} hidden': 'Pokaż dalsze kolumny, ukrytych: {count}',
  '{count} more →': 'jeszcze {count} →',
  'Expand {lane}, {cards}': 'Rozwiń: {lane}, {cards}',
  'Expand {lane}': 'Rozwiń: {lane}',
  'Collapse {lane}': 'Zwiń: {lane}',
  'No matching cards': 'Brak pasujących kart',
  'No cards yet': 'Brak kart',
  'Show {count} more': 'Pokaż kolejne ({count})',
  'Show {count} older': 'Pokaż starsze ({count})',
  'Show the rest ({count})': 'Pokaż resztę ({count})',
  'Show fewer': 'Pokaż mniej',
};

export const plurals: Record<string, PluralForms> = {
  // The Backlog's count says "items" in English whatever the number, so that is the key.
  items: ['element', 'elementy', 'elementów'],
  // An adjective takes the noun's form, so the pair is counted as one.
  'unfinished task': ['nieukończone zadanie', 'nieukończone zadania', 'nieukończonych zadań'],
  'deleted task': ['usunięte zadanie', 'usunięte zadania', 'usuniętych zadań'],
};
