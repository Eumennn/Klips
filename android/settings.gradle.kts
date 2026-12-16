pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "KLIPS"
include(":app")
// stands in for TikTok and WhatsApp in the emulator test
if (providers.gradleProperty("withX86").isPresent) include(":buddy")
