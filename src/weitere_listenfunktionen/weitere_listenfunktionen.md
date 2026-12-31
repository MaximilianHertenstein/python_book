# Weitere Listenfunktionen

Neben `append` gibt es noch weitere Methoden, mit denen wir den *Wert*
einer *Liste* ändern können.

## Ein Element entfernen

Mit der Methode `remove` können wir ein Element aus einer *Liste*
entfernen. Als *Argument* übergeben wir das Element und nicht seinen
*Index*.

``` python, py-execute
names = ['Alex', 'Ida', 'Nino']
names.remove('Ida')
names
```

Wenn das Element mehrmals vorkommt, wird nur das erste entfernt.

``` python, py-execute
numbers = [3, 5, 3]
numbers.remove(3)
numbers
```

Wenn das Element nicht vorkommt, erhalten wir einen `ValueError`.

``` python, py-execute
names = ['Alex', 'Nino']
names.remove('Ida')
```

## Alle Elemente entfernen

Mit der Methode `clear` können wir alle Elemente aus einer *Liste*
entfernen. Danach ist die *Liste* leer.

``` python, py-execute
names = ['Alex', 'Ida', 'Nino']
names.clear()
names
```
