# Amigo Secreto — Sorteo Elegante en Vivo

- **Enlace público publicado:** https://amigo-secreto-dp-2026.web.app
- **Proyecto Firebase:** `amigo-secreto-dp-2026` (Región Firestore: `southamerica-west1`)

## Funcionamiento

1. **Un único link general (`?sorteo=ID`):** el organizador crea el sorteo y comparte un solo enlace en el grupo de WhatsApp.
2. **Doble bloqueo en tiempo real:**
   - En cuanto un participante abre su nombre, queda tachado y bloqueado con candado (`Ya abierto`) en todos los demás celulares.
   - Quien ya abrió su nombre queda vinculado a su turno y **no puede abrir el nombre de ninguna otra persona**.
3. **Panel del administrador sin spoilers (`?sorteo=ID&admin=KEY`):** muestra en vivo cuántos han abierto (`X / N abiertos`) sin mostrar los resultados y permite desbloquear un nombre si alguien tocó otro por error.
4. **Tarjeta PNG de alta resolución (`1080×1600`):** descargable o compartible desde el teléfono.

## Redesplegar cambios

Desde esta carpeta (`c:\Users\david\Documents\amigo-secreto`):

```powershell
npx.cmd -y firebase-tools@latest deploy --only firestore:rules,hosting --project amigo-secreto-dp-2026
```
