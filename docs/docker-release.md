# Versioned Docker releases

The [manual release workflow](../.github/workflows/release.yml) builds the API
and web Dockerfiles from one checkout of `YASHAVARDHAN-SG/amuzment-park`
on `main`. Both builds use the application repository root as their context.
The GitHub runner builds Linux AMD64 images. The existing EC2 Docker host
pulls the exact published digests. No local Docker installation is required.

### One-time setup

1. Provision the private wonderpark ECR repository in us-east-1 through the separate amuzment-park-infra repository. Keep Terraform and state there. Coordinate releases with infrastructure changes because concurrency groups are repository-specific.
2. Configure the application repository's Actions variable
   `AWS_RELEASE_ROLE_ARN` for a role trusted by the main branch through OIDC.
   It needs ECR login, repository describe/list, image push and pull for
   `wonderpark`, EC2 DescribeInstances, SSM DescribeInstanceInformation,
   GetCommandInvocation and SendCommand for AWS-RunShellScript on the
   WonderPark host. This grants host command execution. Protect main and
   review workflow edits. The role must trust this application repository's main branch OIDC subject.
3. Ensure the running EC2 host appears online in Systems Manager. Its
   instance profile needs SSM agent permissions and ECR login and pull access.
   Docker, AWS CLI, Bash, curl and flock must be available. Reserve port 80
   for the web container. The API and database need no public ports.
4. On the host, provision a root-only `/etc/wonderpark/api.env` (mode 600)
   with `DATABASE_URL` pointing to a reachable PostgreSQL database,
   `JWT_SECRET` containing a persistent random secret of at least 32 characters,
   and `WEB_ORIGIN` matching the browser origin. Set other integrations as
   needed. Keep credentials off GitHub and out of images. The DB subnet
   group alone does not provide PostgreSQL. Back up the database before each
   release because the API applies migrations on startup. Provide HTTPS
   termination before using real credentials or customer data.

### Publish and deploy

Choose **Actions → Release WonderPark → Run workflow**, select **main** and
enter a new version such as `1.0.0`. Check that the application commit is the
one you intend to release. The workflow verifies that the server is online,
builds both images, publishes `wonderpark:api-1.0.0` and
`wonderpark:web-1.0.0`, then runs [the deployment script](../scripts/deploy-app.sh)
through SSM. The run summary records the source commit and digests.

Check the homepage and `/api/health`. The script attempts to restore the old
web container on a failed cutover. It cannot reverse database migrations.
Tags are immutable. If either tag was published before a failure, inspect
the SSM command and fix the cause before releasing a new version.
Retained images consume ECR and local disk space.
