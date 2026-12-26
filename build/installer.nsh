; After an update the generated uninstaller restores ".wboard" to itself instead of removing it.
!macro customUnInstall
  DeleteRegKey SHCTX "Software\Classes\.wboard"
  DeleteRegKey SHCTX "Software\Classes\Whiteboard board"
!macroend
