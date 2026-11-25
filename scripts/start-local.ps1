param(
    [int] $WebPort = 8080,
    [int] $DatabasePort = 55432,
    [string] $PostgresBin = '',
    [string] $DataDirectory = ''
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
Push-Location $project
$databaseStartedHere = $false
try {
    $runtime = Join-Path $project '.local'
    New-Item -ItemType Directory -Force -Path $runtime | Out-Null
    if (!$PostgresBin) {
        $pg = Get-Command pg_ctl -ErrorAction SilentlyContinue
        if ($pg) {
            $PostgresBin = Split-Path -Parent $pg.Source
        } else {
            $installation = Get-ChildItem (Join-Path $env:ProgramFiles 'PostgreSQL') -Directory -ErrorAction SilentlyContinue |
                Where-Object { Test-Path (Join-Path $_.FullName 'bin/pg_ctl.exe') } |
                Sort-Object { [int]$_.Name } -Descending | Select-Object -First 1
            if ($installation) { $PostgresBin = Join-Path $installation.FullName 'bin' }
        }
    }
    if (!$PostgresBin -or !(Test-Path (Join-Path $PostgresBin 'pg_ctl.exe'))) {
        throw 'Install PostgreSQL or specify -PostgresBin. You can also use docker compose up --build.'
    }

    $java = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin/java.exe' } else { $null }
    if (!$java -or !(Test-Path $java)) {
        $jdk = Get-ChildItem (Join-Path $env:ProgramFiles 'Java') -Directory -ErrorAction SilentlyContinue |
            Where-Object { Test-Path (Join-Path $_.FullName 'bin/javac.exe') } |
            Sort-Object Name -Descending | Select-Object -First 1
        if (!$jdk) { throw 'Install JDK 21 or later and set JAVA_HOME to the JDK directory.' }
        $env:JAVA_HOME = $jdk.FullName
        $java = Join-Path $env:JAVA_HOME 'bin/java.exe'
    }

    $mvn = Get-Command mvn -ErrorAction SilentlyContinue
    if ($mvn) {
        $maven = $mvn.Source
    } else {
        $mavenVersion = '3.9.11'
        $maven = Join-Path $runtime "apache-maven-$mavenVersion/bin/mvn.cmd"
        if (!(Test-Path $maven)) {
            $download = "https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/$mavenVersion/apache-maven-$mavenVersion-bin.zip"
            $archive = Join-Path $runtime 'apache-maven.zip'
            $expected = ([string](Invoke-WebRequest -UseBasicParsing ($download + '.sha512')).Content).Trim().Split(' ')[0]
            Invoke-WebRequest -UseBasicParsing $download -OutFile $archive
            if ((Get-FileHash -Algorithm SHA512 $archive).Hash -ne $expected) {
                throw 'The Maven archive checksum did not match.'
            }
            Expand-Archive -LiteralPath $archive -DestinationPath $runtime -Force
        }
    }

    & $maven -B "-Dmaven.repo.local=$(Join-Path $runtime 'm2')" package
    if ($LASTEXITCODE -ne 0) { throw 'Maven build failed.' }

    $pgControl = Join-Path $PostgresBin 'pg_ctl.exe'
    $cluster = if ($DataDirectory) { $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($DataDirectory) } else { Join-Path $runtime 'postgres-data' }
    $password = if ($env:POSTGRES_PASSWORD) { $env:POSTGRES_PASSWORD } else { 'bus-local-only' }
    if (!(Test-Path (Join-Path $cluster 'PG_VERSION'))) {
        $passwordFile = Join-Path $runtime 'postgres-init-password'
        try {
            [IO.File]::WriteAllText($passwordFile, $password + [Environment]::NewLine, [Text.UTF8Encoding]::new($false))
            & (Join-Path $PostgresBin 'initdb.exe') -D $cluster -U bustracking -A scram-sha-256 -E UTF8 --locale=C "--pwfile=$passwordFile"
            if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL initialization failed.' }
        } finally {
            if (Test-Path -LiteralPath $passwordFile) { Remove-Item -LiteralPath $passwordFile }
        }
    }
    & $pgControl -D $cluster status | Out-Null
    if ($LASTEXITCODE -ne 0) {
        & $pgControl -D $cluster -l (Join-Path $runtime 'postgres.log') -o "-h 127.0.0.1 -p $DatabasePort" -w start
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL startup failed. See .local/postgres.log.' }
        $databaseStartedHere = $true
    }
    $env:PGPASSWORD = $password
    $psql = Join-Path $PostgresBin 'psql.exe'
    $databaseExists = & $psql -h 127.0.0.1 -p $DatabasePort -U bustracking -d postgres -tA -w -c "SELECT 1 FROM pg_database WHERE datname='bustracking'"
    if ($LASTEXITCODE -ne 0) { throw 'Cannot connect to the project PostgreSQL cluster.' }
    if ($databaseExists -ne '1') {
        & (Join-Path $PostgresBin 'createdb.exe') -h 127.0.0.1 -p $DatabasePort -U bustracking -w bustracking
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the project database.' }
    }
    Write-Host "Avtobusy Serpukhova: http://127.0.0.1:$WebPort"
    $env:SPRING_DATASOURCE_PASSWORD = $password
    $options = @("--spring.datasource.url=jdbc:postgresql://127.0.0.1:$DatabasePort/bustracking",
        "--server.port=$WebPort", '--server.address=127.0.0.1')
    & $java -jar (Join-Path $project 'target/bustracking-1.0.0.jar') @options
    if ($LASTEXITCODE -ne 0) { throw 'The web application stopped with an error.' }
} finally {
    if ($databaseStartedHere) { & $pgControl -D $cluster -m fast -w stop }
    Pop-Location
}
