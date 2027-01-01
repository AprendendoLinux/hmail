package notas

import "crypto/rand"

func novoID() string { return rand.Text()[:16] }
