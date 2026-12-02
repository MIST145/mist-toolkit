# O bridge JS é acedido por reflexão a partir do WebView: nunca remover nomes.
-keepclassmembers class com.mist.toolkit.MistBridge {
  public *;
}
-keepattributes JavascriptInterface
