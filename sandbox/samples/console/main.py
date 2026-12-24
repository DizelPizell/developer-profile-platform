"""Asks for numbers and prints their sum."""

total = 0.0
print("Сумматор. Введите число, пустая строка — выход.")
while line := input("> ").strip():
    try:
        total += float(line)
    except ValueError:
        print("Это не число")
        continue
    print("Сумма:", total)
