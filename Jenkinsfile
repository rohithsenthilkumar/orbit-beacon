
pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 20, unit: 'MINUTES')
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
    }

    stages {
        stage('Checkout Verification') {
            steps {
                echo 'Beacon repository checked out successfully!'
                sh 'pwd'
                sh 'git rev-parse --short HEAD'
                sh 'ls -la'
            }
        }

        stage('Environment Verification') {
            steps {
                sh 'whoami'
                sh 'git --version'
                sh 'docker --version'
            }
        }

        stage('Lint and Test') {
            steps {
                script {
                    def services = ['api', 'worker', 'frontend']

                    for (service in services) {
                        stage("${service.capitalize()} Checks") {
                            sh """
                                docker run --rm \
                                  -v "\$WORKSPACE/services/${service}:/app" \
                                  -w /app \
                                  node:20-alpine \
                                  sh -c 'npm ci && npm run lint && npm test'
                            """
                        }
                    }
                }
            }
        }
    }
}
