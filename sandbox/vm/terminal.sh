#!/bin/sh
# One visitor's shell in the project's image. $1 is the image.
command=$(docker inspect -f '{{join .Config.Entrypoint " "}} {{join .Config.Cmd " "}}' "$1")
printf 'Временная копия проекта, данные не сохраняются.\nКоманда запуска: %s\n\n' "$command"
exec docker run -it --rm --entrypoint sh "$1"
